'use client';

import React, { createContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { jwtDecode } from 'jwt-decode';
import { BackendRole } from '@/types';
import { PASSWORD_CHANGE_REQUIRED_EVENT, UNAUTHORIZED_EVENT, USAGE_POLICY_REQUIRED_EVENT } from '@/services/httpClient';
import { authService } from '@/services/authService';
import { usagePolicyService } from '@/services/usagePolicyService';
import { API_TIMEOUT } from '@/config/appConfig';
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
   * DECISION(#224): desde BACK #203 el servidor exige la aceptación (403 USAGE_POLICY_ACCEPTANCE_REQUIRED en toda petición del
   * personal) y GET /v1/me/usage-policy la informa. Este estado es la capa de interfaz y su respaldo: se rehidrata con ese GET
   * y el almacenamiento local solo conserva el último estado conocido para cuando el servidor no responde.
   * Opcional en el tipo para que los dobles de prueba existentes sigan siendo válidos.
   */
  usagePolicyPending?: UsagePolicyPending | null;
  /**
   * El personal sin pendiente guardado aún espera la primera respuesta de GET /v1/me/usage-policy (tope API_TIMEOUT).
   * Mientras es true, el escudo muestra el cargador en lugar del portal. Opcional por los dobles de prueba.
   */
  usagePolicyChecking?: boolean;
  /** Hay una consulta de GET /v1/me/usage-policy en vuelo. Opcional por los dobles de prueba. */
  usagePolicyFetching?: boolean;
  /** Vuelve a consultar GET /v1/me/usage-policy (por ejemplo tras un fallo con el pendiente sin versión); resuelve al terminar. Opcional por los dobles de prueba. */
  refreshUsagePolicy?: () => Promise<void>;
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

/** Persiste el pendiente de política atado al `sub` (solo su hash, nunca el correo en claro). */
function persistUsagePolicy(sub: string, version: string): void {
  localStorage.setItem(USAGE_POLICY_STORAGE_KEY, JSON.stringify({ subHash: sha256Hex(sub), version }));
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
  // Token para el que ya respondió (o venció el tope de) GET /v1/me/usage-policy; gobierna `usagePolicyChecking` sin parpadeos.
  const [policyCheckedToken, setPolicyCheckedToken] = useState<string | null>(null);
  // Id de la última consulta de la política: invalidar la sesión, iniciar sesión o abortar lo incrementa y descarta respuestas viejas.
  const [policyFetching, setPolicyFetching] = useState(false);
  const policyRequestRef = useRef(0);
  const policyInFlightRef = useRef<{ token: string; controller: AbortController; promise: Promise<void> } | null>(null);
  // Estado vigente para las respuestas tardías (el closure de la consulta queda viejo).
  const sessionRef = useRef<{ status: AuthStatus; token: string | null; passwordChangeRequired: boolean }>({ status: 'loading', token: null, passwordChangeRequired: false });

  /** Cancela la consulta en vuelo y descarta su respuesta. */
  const abortPolicyRequest = useCallback(() => {
    policyRequestRef.current += 1;
    policyInFlightRef.current?.controller.abort();
    policyInFlightRef.current = null;
    setPolicyFetching(false);
  }, []);

  const invalidateSession = useCallback(() => {
    abortPolicyRequest();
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
  }, [abortPolicyRequest]);

  /**
   * Consulta GET /v1/me/usage-policy para el token dado y aplica el resultado; nunca rechaza. Deduplicada: varias llamadas con
   * el mismo token comparten una sola petición. Un fallo (red, tiempo, 5xx, 503, 403 sin código, cuerpo inválido) conserva lo
   * guardado; el 401 y el 403 PASSWORD_CHANGE_REQUIRED los atienden los eventos de httpClient.
   * SECURITY: la respuesta se aplica solo si sigue siendo la última consulta y la sesión es la misma (token del estado y del
   * almacenamiento, sin cierre en curso); si no, se descarta.
   */
  const fetchUsagePolicyStatus = useCallback((startToken: string, sub: string): Promise<void> => {
    const inFlight = policyInFlightRef.current;
    if (inFlight && inFlight.token === startToken) return inFlight.promise;
    const controller = new AbortController();
    policyRequestRef.current += 1;
    const requestId = policyRequestRef.current;
    const isCurrent = () =>
      requestId === policyRequestRef.current
      && !logoutInFlightRef.current
      && localStorage.getItem('token') === startToken
      && sessionRef.current.status === 'authenticated'
      && sessionRef.current.token === startToken;
    const entry = { token: startToken, controller, promise: Promise.resolve() };
    setPolicyFetching(true);
    entry.promise = (async () => {
      try {
        const result = await usagePolicyService.getStatus({ signal: controller.signal });
        if (!isCurrent()) return;
        if (result.accepted) {
          localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
          setUsagePolicyPending(null);
        } else {
          persistUsagePolicy(sub, result.currentVersion);
          setUsagePolicyPending({ version: result.currentVersion });
        }
      } catch {
        // Se conserva el estado guardado (respaldo).
      } finally {
        if (policyInFlightRef.current === entry) {
          policyInFlightRef.current = null;
          setPolicyFetching(false);
        }
        if (isCurrent()) setPolicyCheckedToken(startToken);
      }
    })();
    policyInFlightRef.current = entry;
    return entry.promise;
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
        // DECISION(#224): el pendiente sin versión (403 con el GET fallido) solo vive en memoria; con el mismo token se conserva
        // para que un cambio de ruta o un evento `storage` no lo borre y el portal rebote contra el 403.
        const keepEmpty = sessionRef.current.token === storedToken && can(storedRole, 'usagePolicy.accept');
        setUsagePolicyPending(prev => storedUsagePolicy(decoded.sub, storedRole) ?? (keepEmpty && prev?.version === '' ? prev : null));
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
    sessionRef.current = { status, token, passwordChangeRequired };
  }, [status, token, passwordChangeRequired]);

  // Rehidratación: el personal con la contraseña al día consulta el estado real de la política (el JWT no lo lleva).
  // Va fuera de validateSession para no repetirse con cada evento `storage`.
  useEffect(() => {
    if (status !== 'authenticated' || !token || !role || passwordChangeRequired || !can(role, 'usagePolicy.accept')) return;
    if (policyCheckedToken === token) return;
    let sub: unknown;
    try {
      sub = jwtDecode<JwtPayloadWithExp>(token).sub;
    } catch {
      sub = undefined;
    }
    if (typeof sub !== 'string' || !sub) {
      // Sin `sub` (o JWT ilegible) no hay consulta posible: se usa el respaldo en lugar de dejar el cargador para siempre.
      setPolicyCheckedToken(token);
      return;
    }
    void fetchUsagePolicyStatus(token, sub);
    // Tope de la espera inicial: pasado API_TIMEOUT se usa el respaldo del almacenamiento y la limpieza del efecto cancela
    // la consulta; el siguiente 403 vuelve a consultar.
    const capId = setTimeout(() => setPolicyCheckedToken(token), API_TIMEOUT);
    return () => {
      clearTimeout(capId);
      abortPolicyRequest();
    };
  }, [status, token, role, passwordChangeRequired, policyCheckedToken, fetchUsagePolicyStatus, abortPolicyRequest]);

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

    // El servidor exige la aceptación (BACK #203): se marca el pendiente y se consulta el estado real, una sola vez aunque lleguen varios 403.
    const handleUsagePolicyRequired = (event: Event) => {
      if (logoutInFlightRef.current) return;
      const storedToken = localStorage.getItem('token');
      // SECURITY: el evento lleva la huella del token de la petición; un 403 tardío de otra cuenta o sesión se descarta.
      const tokenHash = (event as CustomEvent<{ tokenHash?: unknown } | null>).detail?.tokenHash;
      if (!storedToken || typeof tokenHash !== 'string' || tokenHash !== sha256Hex(storedToken)) return;
      const storedRole = localStorage.getItem('role') as BackendRole | null;
      if (!storedToken || !storedRole || !ALLOWED_ROLES.includes(storedRole) || !can(storedRole, 'usagePolicy.accept')) return;
      let sub: unknown;
      try {
        sub = jwtDecode<JwtPayloadWithExp>(storedToken).sub;
      } catch {
        return;
      }
      if (typeof sub !== 'string' || !sub) return;
      // La versión guardada para ese sub, o vacía si todavía no se conoce (la pantalla ofrece «Reintentar»).
      setUsagePolicyPending(prev => prev ?? storedUsagePolicy(sub, storedRole) ?? { version: '' });
      if (sessionRef.current.passwordChangeRequired) return;
      void fetchUsagePolicyStatus(storedToken, sub);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === 'role' || e.key === USAGE_POLICY_STORAGE_KEY) {
        validateSession();
      }
    };

    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    window.addEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, handlePasswordChangeRequired);
    window.addEventListener(USAGE_POLICY_REQUIRED_EVENT, handleUsagePolicyRequired);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.removeEventListener(USAGE_POLICY_REQUIRED_EVENT, handleUsagePolicyRequired);
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
      window.removeEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, handlePasswordChangeRequired);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [invalidateSession, validateSession, fetchUsagePolicyStatus]);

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
   * `usagePolicy` es el estado del login: si se pasa, escribe o borra el pendiente persistido; si no (cambio de contraseña, que desde
   * BACK #203 sí informa la política pero aquí no se usa), conserva el pendiente cuando el `sub` del token coincide y lo descarta
   * en otro caso; la rehidratación (GET /v1/me/usage-policy) confirma después el estado real con el token nuevo.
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

      // Con el mismo token la consulta en vuelo sigue siendo válida; con otro, isCurrent la descarta de todos modos.
      if (sessionRef.current.token !== newToken) abortPolicyRequest();
      localStorage.setItem('token', newToken);
      localStorage.setItem('role', newRole);
      if (nextPolicy) {
        persistUsagePolicy(decoded.sub as string, nextPolicy.version);
      } else {
        localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
      }
      serverRequiredTokenRef.current = null;
      // Con el estado del login ya se conoce la política de este token: no hace falta consultarla.
      setPolicyCheckedToken(usagePolicy ? newToken : null);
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
    // SECURITY: una consulta en vuelo con accepted=false no debe reimponer el pendiente tras aceptar.
    abortPolicyRequest();
    localStorage.removeItem(USAGE_POLICY_STORAGE_KEY);
    setUsagePolicyPending(null);
    setPolicyCheckedToken(sessionRef.current.token);
  }, [abortPolicyRequest]);

  /** Vuelve a consultar el estado de la política con la sesión guardada (p. ej. «Reintentar» si el pendiente quedó sin versión). */
  const refreshUsagePolicy = useCallback((): Promise<void> => {
    if (logoutInFlightRef.current) return Promise.resolve();
    const storedToken = localStorage.getItem('token');
    const storedRole = localStorage.getItem('role') as BackendRole | null;
    if (!storedToken || !storedRole || !can(storedRole, 'usagePolicy.accept') || sessionRef.current.passwordChangeRequired) return Promise.resolve();
    try {
      const sub = jwtDecode<JwtPayloadWithExp>(storedToken).sub;
      if (typeof sub === 'string' && sub) return fetchUsagePolicyStatus(storedToken, sub);
    } catch {
      // Token no decodificable: validateSession lo expulsa.
    }
    return Promise.resolve();
  }, [fetchUsagePolicyStatus]);

  const usagePolicyChecking =
    status === 'authenticated' && !!token && !!role && can(role, 'usagePolicy.accept')
    && passwordChangeRequired !== true && !usagePolicyPending && policyCheckedToken !== token;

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
    <AuthContext.Provider value={{ token, role, status, sessionValid, passwordChangeRequired, usagePolicyPending, usagePolicyChecking, usagePolicyFetching: policyFetching, refreshUsagePolicy, completeUsagePolicy, loggingOut, login, logout, validateSession, isSessionPhysicallyValid }}>
      {children}
    </AuthContext.Provider>
  );
};
