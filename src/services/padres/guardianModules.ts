// src/services/padres/guardianModules.ts
// Registro de módulos del portal del apoderado CONECTADOS en el frontend: su vista consume el backend real.
// Que exista el endpoint no basta: un módulo entra al registro en el PR que conecta su vista (libreta #56,
// justificaciones #57, incidencias #59, notificaciones #185, mensajería #187, inicio #214). Una ruta cuyo módulo no está registrado no muestra
// datos reales y conserva el aviso de módulo simulado. En modo MOCK, los módulos registrados usan igualmente sus
// servicios reales y el adaptador simulado de httpClient los responde (src/mocks/http); en LOCAL y PRODUCTION, el backend.
// A diferencia de MODULOS_CON_BACKEND de src/lib/api.ts, aquí no se sirven datos de demostración como reales.

export type GuardianModulo =
  | 'inicio' // FRONT #214: panel de /padre con libretas (published/report), asistencia de 30 días e incidencias (3 últimas)
  | 'hijos' // GET /v1/guardian/students (#33, FRONT #54)
  | 'asistencia' // GET /v1/guardian/students/{studentId}/attendance (#55)
  | 'libreta' // FRONT #56: GET .../bimesters/published, .../report y .../report.pdf
  | 'incidencias' // FRONT #59, BACK #117: GET .../incidents
  | 'justificaciones' // FRONT #57: .../attendance/{attendanceId}/justifications y .../justifications
  | 'notificaciones' // FRONT #185, RFC-026: GET/PATCH /v1/me/notifications
  | 'mensajeria'; // FRONT #187: /v1/me/conversations (messagingService)

export const GUARDIAN_MODULOS_CON_BACKEND: ReadonlySet<GuardianModulo> = new Set<GuardianModulo>(['inicio', 'hijos', 'asistencia', 'libreta', 'incidencias', 'justificaciones', 'notificaciones', 'mensajeria']);

// Rutas reales bajo /padre/* y el módulo que consumen. Una ruta nueva de /padre/* sin módulo registrado (hoy no queda ninguna) es simulada y muestra el aviso.
export const GUARDIAN_RUTAS_MODULO: Readonly<Record<string, GuardianModulo>> = {
  '/padre': 'inicio',
  '/padre/hijos': 'hijos',
  '/padre/asistencia': 'asistencia',
  '/padre/libreta': 'libreta',
  '/padre/incidencias': 'incidencias',
  '/padre/justificacion': 'justificaciones',
  '/padre/avisos': 'notificaciones',
  '/padre/mensajeria': 'mensajeria',
};

// '/padre' es prefijo de todas las rutas del portal: solo coincide la ruta exacta, para que una ruta nueva sin registrar
// conserve el aviso de simulado.
const GUARDIAN_RUTAS_EXACTAS: ReadonlySet<string> = new Set(['/padre']);

export function guardianModuloDeRuta(pathname: string | null | undefined): GuardianModulo | null {
  if (!pathname) return null;
  for (const [ruta, modulo] of Object.entries(GUARDIAN_RUTAS_MODULO)) {
    if (pathname === ruta || (!GUARDIAN_RUTAS_EXACTAS.has(ruta) && pathname.startsWith(`${ruta}/`))) return modulo;
  }
  return null;
}

/** true si la vista usa los servicios reales (backend, o el adaptador simulado en MOCK): el módulo está registrado. */
export function guardianModuloUsaBackend(
  modulo: GuardianModulo,
  registro: ReadonlySet<GuardianModulo> = GUARDIAN_MODULOS_CON_BACKEND,
): boolean {
  return registro.has(modulo);
}

/** El aviso de módulo simulado se oculta solo en rutas cuyo módulo usa los servicios reales. */
export function rutaPadreMuestraAvisoSimulado(
  pathname: string | null | undefined,
  registro: ReadonlySet<GuardianModulo> = GUARDIAN_MODULOS_CON_BACKEND,
): boolean {
  const modulo = guardianModuloDeRuta(pathname);
  return !modulo || !guardianModuloUsaBackend(modulo, registro);
}
