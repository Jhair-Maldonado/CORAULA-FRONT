// src/services/student/studentModules.ts
// Registro de rutas del portal del alumno CONECTADAS en el frontend: su vista consume el backend real (en MOCK, el adaptador
// simulado de httpClient responde a los mismos servicios). Una ruta no registrada conserva el aviso de módulo simulado.
// Es el equivalente de src/services/padres/guardianModules.ts. Un módulo entra al registro en el PR que conecta su vista
// (inicio #171, horario #172, asistencia y calificaciones #173/#174, mensajes #187, materiales #52).

/** Rutas del portal del alumno con datos reales. */
export const STUDENT_REAL_ROUTES: readonly string[] = [
  '/alumno', '/alumno/horario', '/alumno/asistencia', '/alumno/calificaciones', '/alumno/mensajes',
  '/alumno/materiales', // FRONT #52: GET/POST /v1/student/section-courses/{id}/materials (BACK #183); incluye /alumno/materiales/{id}
];

// Solo estas rutas cubren también sus subrutas; el resto coincide exacta, como antes de #52.
const PREFIX_ROUTES: ReadonlySet<string> = new Set(['/alumno/materiales']);

const normalize = (pathname: string | null | undefined): string => (pathname ?? '').replace(/\/+$/, '') || '/';

/** true si la ruta está registrada, o cuelga de una ruta de prefijo (`/alumno/materiales/301`); `/alumno/materiales-x` y `/alumno/horario/x` no. */
export function rutaAlumnoUsaBackend(pathname: string | null | undefined, registro: readonly string[] = STUDENT_REAL_ROUTES): boolean {
  const path = normalize(pathname);
  return registro.some(route => path === route || (PREFIX_ROUTES.has(route) && path.startsWith(`${route}/`)));
}

/** El aviso de módulo simulado se oculta solo en rutas registradas. */
export function rutaAlumnoMuestraAvisoSimulado(pathname: string | null | undefined, registro: readonly string[] = STUDENT_REAL_ROUTES): boolean {
  return !rutaAlumnoUsaBackend(pathname, registro);
}
