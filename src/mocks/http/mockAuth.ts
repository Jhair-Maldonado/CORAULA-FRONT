// Login del modo MOCK. Estos usuarios solo existen dentro del adaptador simulado, que no se incluye fuera de MOCK.
import type { BackendRole } from '@/types';
import { can } from '@/config/permissions';
import type { MockStore } from './fixtures/shared';
import { asObject, fail, ok, type MockReply, type MockRoute, type MockSession } from './mockHttp';

export const MOCK_USERS: Readonly<Record<string, BackendRole>> = {
  'admin@demo.local': 'ADMINISTRADOR',
  'secretaria@demo.local': 'DIRECTIVO',
  'docente@demo.local': 'DOCENTE',
  'padre@demo.local': 'APODERADO',
  'alumno@demo.local': 'ESTUDIANTE',
};
export const MOCK_LOCKED_USER = 'bloqueado@demo.local';
export const MOCK_MIN_PASSWORD = 8;
const SESSION_SECONDS = 8 * 60 * 60;

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

/** JWT sin firma válida (alg "none"), decodificable por jwtDecode: rol y expiración a 8 h. */
export function createMockToken(email: string, role: BackendRole, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const header = base64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({ sub: email, role, mock: true, iat, exp: iat + SESSION_SECONDS }));
  return `${header}.${payload}.sin-firma`;
}

/** Sesión del encabezado Authorization; null si falta, no es un token simulado o expiró. */
export function sessionFromAuthorization(header: unknown, now = Date.now()): MockSession | null {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  try {
    const payload = asObject(JSON.parse(fromBase64Url(header.slice(7).split('.')[1] ?? '')));
    const email = typeof payload.sub === 'string' ? payload.sub : '';
    const role = MOCK_USERS[email];
    if (!role || payload.role !== role || typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return null;
    return { email, role };
  } catch {
    return null;
  }
}

/** Versión vigente de la política de uso en el mock; el backend real la informa en el login. */
export const MOCK_USAGE_POLICY_VERSION = 'v1';
const USAGE_POLICY_VERSION_MAX = 64;

const baseLoginResponse = (email: string, role: BackendRole) => ({ token: createMockToken(email, role), tokenType: 'Bearer', role, passwordChangeRequired: false });

/** Login: el personal que aún no aceptó la política en esta sesión del navegador la debe aceptar; apoderado y alumno, nunca. */
const loginResponse = (email: string, role: BackendRole, store: MockStore) => ({
  ...baseLoginResponse(email, role),
  usagePolicyAcceptanceRequired: can(role, 'usagePolicy.accept') && !store.usagePolicyAcceptances.has(email),
  usagePolicyVersion: MOCK_USAGE_POLICY_VERSION,
});

/** Rutas exentas del bloqueo por política pendiente (las mismas del backend, BACK #203): estado y aceptación, logout y cambio de contraseña. */
const USAGE_POLICY_EXEMPT = /^\/v1\/me\/usage-policy(\/.*)?$|^\/v1\/auth\/(login|logout|change-password)$/;

/**
 * Como `UsagePolicyRequiredFilter` del backend: el personal sin aceptación recibe 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED`
 * en cualquier ruta autenticada no exenta. El mock no modela la contraseña pendiente (siempre es false), así que la prioridad
 * contraseña → política no tiene caso aquí. Devuelve null si la petición puede continuar.
 */
export function usagePolicyBlock(session: MockSession | null, path: string, store: MockStore): MockReply | null {
  if (!session || !can(session.role, 'usagePolicy.accept') || USAGE_POLICY_EXEMPT.test(path)) return null;
  if (store.usagePolicyAcceptances.has(session.email)) return null;
  return fail(403, 'Debes aceptar la política de uso para continuar.', 'USAGE_POLICY_ACCEPTANCE_REQUIRED');
}

export const authRoutes: MockRoute[] = [
  {
    method: 'POST',
    pattern: '/v1/auth/login',
    handler: ({ body, store }) => {
      const { email, password } = asObject(body);
      const correo = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (correo === MOCK_LOCKED_USER) return fail(423, 'Cuenta temporalmente bloqueada.', 'ACCOUNT_LOCKED');
      const role = MOCK_USERS[correo];
      if (!role || typeof password !== 'string' || password.length < MOCK_MIN_PASSWORD) return fail(401, 'Credenciales inválidas.');
      return ok(loginResponse(correo, role, store));
    },
  },
  {
    // 204 sin cuerpo, para los cinco roles (como la matriz del backend). El token simulado no se revoca de verdad.
    method: 'POST',
    pattern: '/v1/auth/logout',
    roles: ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'],
    handler: () => ok(undefined, 204),
  },
  {
    method: 'POST',
    pattern: '/v1/auth/change-password',
    roles: ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'],
    handler: ({ body, session, store }) => {
      const { newPassword } = asObject(body);
      if (typeof newPassword !== 'string' || newPassword.length < MOCK_MIN_PASSWORD) {
        return fail(400, 'La nueva contraseña no cumple la política.', 'VALIDATION_ERROR');
      }
      // Como el backend real (BACK #203): la respuesta del cambio trae el estado real de la política.
      return ok({ ...loginResponse(session!.email, session!.role, store) });
    },
  },
  {
    // Estado de la política del personal: la aceptación sale de las aceptaciones en memoria.
    method: 'GET',
    pattern: '/v1/me/usage-policy',
    roles: ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE'],
    handler: ({ session, store }) => {
      const acceptedAt = store.usagePolicyAcceptances.get(session!.email) ?? null;
      return ok({ currentVersion: MOCK_USAGE_POLICY_VERSION, accepted: acceptedAt !== null, acceptedAt });
    },
  },
  {
    // Idempotente: repetir conserva el acceptedAt original. 409 con code si la versión no es la vigente.
    method: 'POST',
    pattern: '/v1/me/usage-policy/acceptance',
    roles: ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE'],
    handler: ({ body, session, store }) => {
      const { version } = asObject(body);
      if (typeof version !== 'string' || version.trim() === '' || version.length > USAGE_POLICY_VERSION_MAX) {
        return fail(400, 'La versión de la política no es válida.', 'VALIDATION_ERROR');
      }
      if (version !== MOCK_USAGE_POLICY_VERSION) {
        return fail(409, 'La versión indicada no es la vigente.', 'USAGE_POLICY_VERSION_MISMATCH');
      }
      const acceptedAt = store.usagePolicyAcceptances.get(session!.email) ?? store.now().toISOString();
      store.usagePolicyAcceptances.set(session!.email, acceptedAt);
      return ok({ version, acceptedAt });
    },
  },
];
