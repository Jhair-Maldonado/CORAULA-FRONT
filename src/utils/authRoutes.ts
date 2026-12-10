import { BackendRole } from '@/types';

/** Roles del personal institucional: acceden por los portales de administración y docente. */
export type StaffRole = Extract<BackendRole, 'ADMINISTRADOR' | 'DIRECTIVO' | 'DOCENTE'>;
/** Roles del portal de estudiantes y familias. */
export type PortalUserRole = Extract<BackendRole, 'ESTUDIANTE' | 'APODERADO'>;

/** Rol del personal institucional (ADMINISTRADOR, DIRECTIVO o DOCENTE). */
export const isStaffRole = (role: BackendRole | null | undefined): role is StaffRole =>
  role === 'ADMINISTRADOR' || role === 'DIRECTIVO' || role === 'DOCENTE';

/** Rol del portal de estudiantes y familias (ESTUDIANTE o APODERADO). */
export const isPortalUserRole = (role: BackendRole | null | undefined): role is PortalUserRole =>
  role === 'ESTUDIANTE' || role === 'APODERADO';

export const CHANGE_PASSWORD_ROUTE = '/cambiar-contrasena';
/** Pantalla obligatoria de aceptación de la política de uso del personal (FRONT #200). */
export const USAGE_POLICY_ROUTE = '/politica-de-uso';

/**
 * Pantalla pública del lector simulado (FRONT #183). Fuera de los portales: no usa la sesión de usuario, así que las barreras
 * globales (cambio de contraseña, política de uso) no deben redirigirla aunque haya un usuario autenticado en el mismo navegador.
 */
export const DEVICE_ROUTE = '/dispositivo';

/** `pathname` es la pantalla del lector o una subruta suya. */
export const isDeviceRoute = (pathname: string | null | undefined): boolean =>
  typeof pathname === 'string' && (pathname === DEVICE_ROUTE || pathname.startsWith(`${DEVICE_ROUTE}/`));

/** Portal de inicio de cada rol autenticado. */
export function portalPathForRole(role: BackendRole | null): string {
  if (role === 'ADMINISTRADOR' || role === 'DIRECTIVO') return '/administrador';
  if (role === 'DOCENTE') return '/docente';
  if (role === 'ESTUDIANTE') return '/alumno';
  if (role === 'APODERADO') return '/padre';
  return '/login';
}

/**
 * Destino tras un login correcto, en este orden: cambio obligatorio de contraseña, aceptación de la política de uso, portal.
 * DECISION(#200): la contraseña va primero porque el backend responde 403 PASSWORD_CHANGE_REQUIRED al resto de la API
 * mientras esté pendiente, y aceptar la política también es una petición autenticada.
 */
export function postLoginPath(role: BackendRole, passwordChangeRequired: boolean, usagePolicyRequired = false): string {
  if (passwordChangeRequired) return CHANGE_PASSWORD_ROUTE;
  if (usagePolicyRequired) return USAGE_POLICY_ROUTE;
  return portalPathForRole(role);
}

/** Inicio de sesión del personal institucional. */
export const STAFF_LOGIN_ROUTE = '/login/security/administrador';
/** Inicio de sesión de apoderados y estudiantes. */
export const PORTAL_LOGIN_ROUTE = '/login';

/** Login al que se vuelve tras perder la sesión estando en `pathname`: el personal usa los portales /administrador y /docente. */
export function loginPathForPathname(pathname: string): string {
  return pathname.startsWith('/administrador') || pathname.startsWith('/docente') ? STAFF_LOGIN_ROUTE : PORTAL_LOGIN_ROUTE;
}

/** Login al que se vuelve tras revocar la sesión de un rol (decisión del usuario, RFC-027). */
export function loginPathForRole(role: BackendRole | null | undefined): string {
  return isStaffRole(role) ? STAFF_LOGIN_ROUTE : PORTAL_LOGIN_ROUTE;
}
