'use client';

import React, { createContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { jwtDecode } from 'jwt-decode';
import { BackendRole } from '@/types';
import { PASSWORD_CHANGE_REQUIRED_EVENT, UNAUTHORIZED_EVENT } from '@/services/httpClient';
import { authService } from '@/services/authService';
import { setAuthNotice } from '@/utils/authNotice';
import { isStaffRole, loginPathForRole } from '@/utils/authRoutes';
import { can } from '@/config/permissions';
import { sha256Hex } from '@/utils/sha256';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

/** Política de uso que la persona debe aceptar antes de usar el portal (FRONT #200). */
export interface UsagePolicyPending {
  /** Versión vigente informada por el login; puede venir vacía si el backend no la envió. */
  version: string;
}

/** Estado de la política que informa el login; el cambio de contraseña no lo envía. */
export interface UsagePolicyLoginState {
  required: boolean;
  version?: string | null;
}

/**
 * Clave de localStorage con `{subHash, version}` mientras la aceptación está pendiente.
 * SECURITY: `subHash` es el SHA-256 del `sub` del JWT (el correo); evita dejar el correo en claro en el navegador.
 * No es un secreto: solo sirve para comprobar que el pendiente pertenece a la cuenta del token actual.
 */
export const USAGE_POLICY_STORAGE_KEY = 'usagePolicyPending';

interface AuthContextType {
  token: string | null;
  role: BackendRole | null;
  status: AuthStatus;
  sessionValid: boolean;
  /**
   * La cuenta debe cambiar su contraseña antes de usar cualquier portal.
   * AuthProvider siempre lo define; es opcional solo para que los dobles de prueba existentes sigan siendo válidos.
   */
  passwordChangeRequired?: boolean;
  /**
   * El personal debe aceptar la política de uso antes de usar cualquier portal (RFC-027). Null si no hay obligación.
   * SECURITY: el bloqueo es solo de interfaz. El backend no exige la aceptación ni bloquea otras APIs; quien llame a la API
   * directamente la omite. TODO(BACK #203): exigirla del lado del servidor (GET /me/usage-policy y filtro análogo a PASSWORD_CHANGE_REQUIRED). Seguimiento en Jhair-Maldonado/coraula-backend#203.
   * Opcional en el tipo para que los dobles de prueba existentes sigan siendo válidos.
   */
  usagePolicyPending?: UsagePolicyPending | null;
  /** Marca la política como aceptada (tras el 200 del backend) y borra el estado persistido. */
  completeUsagePolicy?: () => void;
  /** Hay un cierre de sesión voluntario en curso: las pantallas no deben redirigir por su cuenta ni repetir el cierre. Opcional por los dobles de prueba. */
  loggingOut?: boolean;
  login: (token: string, role: BackendRole, passwordChangeRequired?: boolean, usagePolicy?: UsagePolicyLoginState) => void;
  logout: () => void;
  validateSession: () => void;
  isSessionPhysicallyValid: () => boolean;
}

/**
 * Contexto global de autenticación.
 * Única fuente de verdad para el estado de sesión (token y rol).
 */
export const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface JwtPayloadWithExp {
  exp?: number;
  sub?: string;
  passwordChangeRequired?: boolean;
}

const ALLOWED_ROLES: BackendRole[] = ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'ESTUDIANTE', 'APODERADO'];

/**
 * Pendiente de política guardado para esa persona (`sub` del JWT) y que además puede aceptarla por su rol; null en otro caso.
 * Un `sub` distinto (otra cuenta en el mismo navegador) o un JSON manipulado se ignoran.
 */
function storedUsagePolicy(sub: unknown, role: BackendRole): UsagePolicyPending | null {
  if (typeof sub !== 'string' || !sub || !can(role, 'usagePolicy.accept')) return null;
  const subHash = sha256Hex(sub);
  try {
    const raw = localStorage.getItem(USAGE_POLICY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { subHash: storedHash, version } = parsed as { subHash?: unknown; version?: unknown };
    return storedHash === subHash && typeof version === 'string' ? { version } : null;
  } catch {
    return null;
  }
}

/** Token guardado, decodificable y aún vigente (solo entonces el backend puede revocarlo); null en otro caso. */
function usableStoredToken(): string | null {
  const stored = localStorage.getItem('token');
  if (!stored) return null;
  try {
    const { exp } = jwtDecode<JwtPayloadWithExp>(stored);
    return exp && exp * 1000 > Date.now() ? stored : null;
  } catch {
    return null;
  }
}

/**
 * Proveedor de autenticación que envuelve la aplicación en el RootLayout.
 * Gestiona el ciclo de vida del JWT, sincronización de pestañas (multi-tab) y auto-expiración.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<BackendRole | null>(null);
  const [sessionValid, setSessionValid] = useState<boolean>(false);
  const [passwordChangeRequired, setPasswordChangeRequired] = useState<boolean>(false);
  const [usagePolicyPending, setUsagePolicyPending] = useState<UsagePolicyPending | null>(null);
  // Token para el que el backend respondió 403 PASSWORD_CHANGE_REQUIRED aunque su claim no lo indicara.
  const serverRequiredTokenRef = useRef<string | null>(null);
  const logoutInFlightRef = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const invalidateSession = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
    serverRequiredTokenRef.current = null;
    setToken(null);
    setRole(null);
    setSessionValid(false);
    setPasswordChangeRequired(false);
    setUsagePolicyPending(null);
    setStatus('unauthenticated');
  }, []);

  /**
   * Lee el token físico del disco (localStorage) e hidrata el estado de React.
   * Expulsa la sesión si el JWT está manipulado o expirado.
   */
  const validateSession = useCallback(() => {
    const storedToken = localStorage.getItem('token');
    const storedRole = localStorage.getItem('role') as BackendRole | null;

    if (!storedToken || !storedRole || !ALLOWED_ROLES.includes(storedRole)) {
      invalidateSession();
      return;
    }

    try {
      const decoded = jwtDecode<JwtPayloadWithExp>(storedToken);
      const isExpired = decoded.exp ? decoded.exp * 1000 <= Date.now() : true;
      
      if (isExpired) {
        invalidateSession();
      } else {
        setToken(storedToken);
        setRole(storedRole);
        setSessionValid(true);
        setPasswordChangeRequired(
          decoded.passwordChangeRequired === true || serverRequiredTokenRef.current === storedToken
        );
        // DECISION(#200): el JWT no lleva la política, así que una recarga la recupera de localStorage (solo si el sub coincide).
        setUsagePolicyPending(storedUsagePolicy(decoded.sub, storedRole));
        setStatus('authenticated');
      }
    } catch (error) {
      invalidateSession();
    }
  }, [invalidateSession]);

  useEffect(() => {
    const initializeSession = async () => {
      await Promise.resolve();
      validateSession();
    };
    initializeSession();
  }, [validateSession]);

  useEffect(() => {
    if (status === 'authenticated' && token) {
      try {
        const decoded = jwtDecode<JwtPayloadWithExp>(token);
        if (decoded.exp) {
          const timeToExpiry = (decoded.exp * 1000) - Date.now();
          if (timeToExpiry > 0) {
            const timeoutId = setTimeout(() => {
              invalidateSession();
            }, timeToExpiry);
            return () => clearTimeout(timeoutId);
          } else {
            setTimeout(() => invalidateSession(), 0);
          }
        }
      } catch (e) {
        // Ignorar fallos de decodificación, se manejan en validateSession
      }
    }
  }, [status, token, invalidateSession]);

  useEffect(() => {
    const handleUnauthorized = (event: Event) => {
      // El cierre voluntario ya limpió la sesión y navegará a `/`: un 401 de otra petición no debe provocar una segunda navegación.
      if (logoutInFlightRef.current) return;
      const code = (event as CustomEvent<{ code?: unknown } | null>).detail?.code;
      if (code !== 'SESSION_REVOKED') {
        invalidateSession();
        return;
      }
      // DECISION(#186): el rol se lee ANTES de invalidar. Con varios 401 simultáneos solo el primero encuentra rol
      // en el disco, así que el aviso y la redirección no se duplican. No se llama al logout del backend: la sesión ya está revocada.
      const storedRole = localStorage.getItem('role') as BackendRole | null;
      if (!storedRole || !ALLOWED_ROLES.includes(storedRole)) {
        invalidateSession();
        return;
      }
      setAuthNotice(isStaffRole(storedRole) ? 'SESSION_REVOKED_STAFF' : 'SESSION_REVOKED');
      invalidateSession();
      window.location.replace(loginPathForRole(storedRole));
    };

    const handlePasswordChangeRequired = () => {
      serverRequiredTokenRef.current = localStorage.getItem('token');
      setPasswordChangeRequired(true);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === 'role' || e.key === USAGE_POLICY_STORAGE_KEY) {
        validateSession();
      }
    };

    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    window.addEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, handlePasswordChangeRequired);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
      window.removeEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, handlePasswordChangeRequired);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [invalidateSession, validateSession]);

  /**
   * Validación en crudo y síncrona contra localStorage.
   * Utilizada por los Guards para evitar re-renderizados fantasmas tras navegar con el BFCache.
   */
  const isSessionPhysicallyValid = useCallback(() => {
    if (typeof window === 'undefined') return false;
    
    if (status !== 'authenticated' || !token || !role || !sessionValid) {
      return false;
    }

    const storedToken = localStorage.getItem('token');
    const storedRole = localStorage.getItem('role') as BackendRole | null;

    if (!storedToken || !storedRole || !ALLOWED_ROLES.includes(storedRole)) {
      return false;
    }

    if (storedToken !== token || storedRole !== role) {
      return false;
    }

    try {
      const decoded = jwtDecode<JwtPayloadWithExp>(storedToken);
      const isExpired = decoded.exp ? decoded.exp * 1000 <= Date.now() : true;
      if (isExpired) return false;
      
      return true;
    } catch {
      return false;
    }
  }, [token, role, sessionValid, status]);

  /**
   * Autentica al usuario en el cliente y persiste sus credenciales.
   * También reemplaza el token tras un cambio de contraseña; el evento `storage` sincroniza las demás pestañas.
   * La obligación de cambio se toma de la respuesta o del claim del JWT, lo que sea más restrictivo.
   * `usagePolicy` es el estado del login: si se pasa, escribe o borra el pendiente persistido; si no (cambio de contraseña, cuya
   * respuesta no describe la política), conserva el pendiente cuando el `sub` del token coincide y lo descarta en otro caso.
   * DECISION(#200): el pendiente se guarda con el `sub` para que otra cuenta en el mismo navegador no herede el bloqueo.
   */
  const login = (newToken: string, newRole: BackendRole, newPasswordChangeRequired = false, usagePolicy?: UsagePolicyLoginState) => {
    if (!newToken || !newRole || !ALLOWED_ROLES.includes(newRole)) {
      invalidateSession();
      return;
    }

    try {
      const decoded = jwtDecode<JwtPayloadWithExp>(newToken);
      const isExpired = decoded.exp ? decoded.exp * 1000 <= Date.now() : true;
      
      if (isExpired) {
        invalidateSession();
        return;
      }

      let nextPolicy: UsagePolicyPending | null;
      if (usagePolicy) {
        nextPolicy = usagePolicy.required && can(newRole, 'usagePolicy.accept') ? { version: usagePolicy.version ?? '' } : null;
      } else {
        nextPolicy = storedUsagePolicy(decoded.sub, newRole);
      }

      const hasSub = typeof decoded.sub === 'string' && decoded.sub !== '';
      if (nextPolicy && !hasSub) {
        // SECURITY: sin `sub` no se puede atar el pendiente a la cuenta ni recuperarlo tras una recarga; se falla cerrado.
        invalidateSession();
        return;
      }

      localStorage.setItem('token', newToken);
      localStorage.setItem('role', newRole);
      if (nextPolicy) {
        localStorage.setItem(USAGE_POLICY_STORAGE_KEY, JSON.stringify({ subHash: sha256Hex(decoded.sub as string), version: nextPolicy.version }));
      } else {
        localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
      }
      serverRequiredTokenRef.current = null;
      setUsagePolicyPending(nextPolicy);
      setToken(newToken);
      setRole(newRole);
      setSessionValid(true);
      setPasswordChangeRequired(newPasswordChangeRequired === true || decoded.passwordChangeRequired === true);
      setStatus('authenticated');
      setLoggingOut(false);
    } catch (error) {
      invalidateSession();
    }
  };

  /** Tras el 200 del backend: borra el pendiente de memoria y de localStorage. */
  const completeUsagePolicy = useCallback(() => {
    localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
    setUsagePolicyPending(null);
  }, []);

  /**
   * Cierra la sesión. SECURITY: copia el token y limpia token y rol en el mismo clic, antes de cualquier espera; después
   * revoca la copia en el backend (best effort, timeout corto, sin leer el storage) y recarga en `/` falle o no la red.
   * Sin token o con el token expirado no llama al backend. Mantiene la firma síncrona; `logoutInFlightRef` evita ejecuciones
   * dobles (doble clic, Strict Mode) y silencia los 401 de otras peticiones mientras dura el cierre.
   */
  const logout = () => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    setLoggingOut(true);
    const tokenToRevoke = usableStoredToken();
    invalidateSession();
    void (async () => {
      try {
        if (tokenToRevoke) await authService.logout(tokenToRevoke);
      } catch {
        // Red, 401 o 500: la sesión local ya está cerrada.
      } finally {
        window.location.replace('/');
        logoutInFlightRef.current = false;
      }
    })();
  };

  return (
    <AuthContext.Provider value={{ token, role, status, sessionValid, passwordChangeRequired, usagePolicyPending, completeUsagePolicy, loggingOut, login, logout, validateSession, isSessionPhysicallyValid }}>
      {children}
    </AuthContext.Provider>
  );
};
