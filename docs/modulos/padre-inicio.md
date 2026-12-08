# Padre · Inicio (panel del hijo activo)

## Objetivo
Panel de `/padre` con datos reales del hijo activo (FRONT #214, épica #151). Solo lectura. Conserva el marco de pestañas tipo carpeta y el selector de fichas. Sin datos inventados.

## Rutas
- `/padre` -> `pantallaPrincipalPadre`. Módulo `inicio` registrado en `guardianModules.ts` con coincidencia exacta.
- Pestañas: Resumen General, Calificaciones y Asistencia. No hay pestaña Horario.

## Componentes principales
`feature/padre/vistas/pantallaPrincipal/`: contenedor (carga del contexto, error, sin hijos y pestañas) y, en `component/`, `tabResumen`, `tabCalificaciones`, `tabAsistencia`, `graficoEvolucion` (recharts con variables CSS del tema), `avisoLibretasFallidas` y `bloquesEstado` (carga, error con reintento y vacío). Reutiliza `EstadoHoyCard`, `ResumenAsistencia` e `IncidenciaCard`.

## Estado/contexto
`usePadre()` entrega `hijoActivo`, `isLoading`, `error` y `refreshPadreData`. Los tres hooks se llaman una vez por hijo en el contenedor y pasan los datos a las pestañas: cambiar de pestaña no repite peticiones; cambiar de hijo cancela (`AbortController`) y vuelve a pedir.

## Hooks, adapters y servicios
- `useGuardianPublishedReports(studentId)`: `published` y un `report` por bimestre en paralelo (`Promise.allSettled`); el error de una libreta no afecta a las demás y `retryReport` repite solo esa.
- `useGuardianAttendanceRecent(studentId)` (en `useGuardianAttendanceMonth.ts`): 30 días, conserva `summary` y deriva el estado de hoy.
- `useGuardianRecentIncidents(studentId)`: página 0, tamaño 3, últimos 30 días.
- `guardianHomeAdapter` (puro, tolerante a nulos): promedio simple, puntos del gráfico, tabla de cursos, KPI y tarjeta de libreta.

## Origen de cada dato (R3)
| Elemento | Campo | Endpoint |
|---|---|---|
| Estado de hoy | `records[].date`, `records[].status` (sesiones de hoy) | `GET /v1/guardian/students/{id}/attendance?from&to` |
| KPI Asistencia (30 días) | `summary.present / summary.total` | `GET /v1/guardian/students/{id}/attendance` |
| Pestaña Asistencia | `summary.*` | `GET /v1/guardian/students/{id}/attendance` |
| Bimestres del gráfico y tarjeta de libreta | `bimesterId`, `number`, `publishedAt` | `GET /v1/guardian/students/{id}/bimesters/published` |
| Puntos del gráfico, KPI Promedio y Cursos en riesgo | `courses[].grade` | `GET /v1/guardian/students/{id}/bimesters/{bimesterId}/report` |
| Tabla de Calificaciones | `courses[].areaName`, `courses[].name`, `courses[].grade` | `GET .../bimesters/{bimesterId}/report` |
| Incidencias recientes | `content[]` (`courseName`, `severity`, `description`, `occurredAt`), `totalElements` | `GET /v1/guardian/students/{id}/incidents?page=0&size=3` |
| Selector de hijos | `studentId`, `fullName`, `grade`, `sectionName` | `GET /v1/guardian/students` |

Sin respaldo del backend y retirado: ruta de hoy, próximo curso, hora de entrada, tendencia «vs anterior», «hace 5 min», año fijo, horario y profesor de cada curso.

## Integración backend
- 403: mensaje de `guardianReadErrorMessage` sin «Reintentar». Cada bloque tiene su carga, vacío y error con reintento independiente.
- Si una libreta falla se muestra «No se pudo cargar la libreta del Bimestre N.» con «Reintentar» solo para esa.

## Mocks temporales
Fixtures de `src/mocks/http/fixtures/apoderado.ts` y `shared.ts`: Ana (3 bimestres publicados, notas menores que 11), Luis (un curso sin ninguna nota en el I Bimestre), Sofía (sin libretas).

## Decisiones técnicas
- DECISION(#214): cada punto del gráfico es el promedio simple de `courses[].grade` ignorando los cursos sin nota (null), a 1 decimal; sin ninguna nota no hay punto. Es referencial y así se rotula («Promedio simple de los cursos (referencial)»).
- DECISION(#214): los cursos no tienen id; se emparejan entre bimestres por (areaName, name) y se ordenan por área y curso con `localeCompare('es')`.
- DECISION(#214): el KPI de asistencia cuenta solo `PRESENTE` sobre el total, como `ResumenAsistencia`.
- DECISION(#214): la pestaña Horario se agregará cuando exista un endpoint de horario para el APODERADO.
- Limpieza (R10): se retiraron `getDashboardResumen`, `getMockResumenDashboard`, `ResumenDashboardPadre` y los huérfanos del apoderado en `padreService.ts`, `src/lib/api.ts`, `mockPadres.ts` y `types/padre.ts`.

## Pendientes
- [ ] Endpoint de horario para el apoderado y su pestaña.
- [ ] Retirar `src/lib/api.ts` (#176).
