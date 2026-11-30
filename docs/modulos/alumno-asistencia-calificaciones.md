# Módulo Alumno: asistencia y calificaciones

## Objetivo
Asistencia propia por mes (`/alumno/asistencia`) y libreta publicada con descarga del PDF (`/alumno/calificaciones`) con datos reales
de `/api/v1/student/*` (B#140). El diseño es el de siempre; solo cambia la fuente de datos. Issues FRONT #173 y #174.

## Rutas
- `/alumno/asistencia` -> `VistaAsistenciaAlumno`: selector de mes, calendario, filtro por tipo y resumen del mes.
- `/alumno/calificaciones` -> `VistaCalificacionesAlumno`: selector de bimestre publicado, filtro por curso, tabla de criterios y tarjeta de resumen con el PDF.

## Componentes principales
- `StudentProfileGate` envuelve ambas vistas: sin matrícula activa muestra «No tienes una matrícula activa» y no se pide nada más.
- `CalendarioAsistenciaAlumno`: navegación de mes, leyenda y celdas con ícono, «{n} sesión/es» y recuadro emergente (hover y `group-focus-within`).
- `CalificacionesTable` (columnas Curso, Área, Criterios y Final) y `LibretaResumenCard` (periodo, bimestre, fecha, resumen por área, «Descargar PDF»).

## Servicios y capas
`vista -> hook -> adapter -> studentPortalService (httpClient) -> tipos studentPortalApi`.
- `attendance(from, to, studentId)` -> `GET /v1/student/attendance?from&to` (hasta 92 días).
- `publishedBimesters()` -> `GET /v1/student/bimesters/published`; `report(id, studentId)` -> `GET .../{id}/report`.
- `reportPdf(id, { fallbackName, signal })` -> `GET .../{id}/report.pdf`: blob con `Accept: application/pdf`; exige 200, blob no vacío y
  `application/pdf`; nombre de `Content-Disposition` saneado o de respaldo; los errores JSON llegan como Blob y se convierten con `withJsonErrorBody`.
- Adaptadores: `studentAttendanceAdapter` (límites de mes, filtros, resumen, calendario) y `studentReportAdapter` (opciones, filas, áreas, insignia).
- Hooks: `useStudentAttendanceMonth` (loadKey = rango, cancelación) y `useStudentReports` (lista, libreta, «no disponible» y descarga con `downloadBlob`).

## Origen de cada dato (R3)
| Elemento | Campo | Endpoint |
|---|---|---|
| Mes y rango | reloj de Lima; `from` = día 1, `to` = último día u hoy | `/attendance` |
| Celda del día | peor estado de `records[]` del día (inasistencia, tardanza, justificada, presente) | `/attendance` |
| Recuadro emergente | `courseName`, `startTime`-`endTime`, `status`, `justified`, `justification.status` | `/attendance` |
| Resumen: Asistencias, Tardanzas, Inasistencias | `summary.present`, `summary.late`, `summary.absent` | `/attendance` |
| Resumen: Faltas justificadas | `records[]` con `INASISTENCIA` y `justified` | `/attendance` |
| «{present} de {total} sesiones» | `summary.present`, `summary.total` | `/attendance` |
| Filtro Justificadas | `justified` de cada fila | `/attendance` |
| Selector «{name} · {academicPeriodName}» | `published[]` (la primera es la predeterminada) | `/bimesters/published` |
| Insignia «Publicada el dd/mm/aaaa» | `publishedAt` (fecha de Lima) | `/report` |
| Tabla: curso, área, criterios, final | `courses[].name/areaName/criteria[]/grade` | `/report` |
| Resumen por área | `areas[]` | `/report` |
| Periodo y bimestre de la tarjeta | `period.name`, `bimester.name` | `/report` |
| Descargar PDF | archivo | `/report.pdf` |

Sin campo en el backend y por eso omitido (R3): porcentaje de asistencia y «85 % reglamentario», hora de llegada, método de marcación o biometría (R9),
promedio general, tendencia y comparativa de periodo, exámenes, tareas, participación, promedio por curso, docente titular, fecha de corte y acciones del apoderado (justificar, plazo).

## Reglas de negocio
- DECISION(#173): el alumno navega desde enero del año actual (Lima) hasta el mes actual; «›» se deshabilita en el mes actual y «‹» en enero. El backend no rechaza fechas
  futuras (recorta a hoy), así que el límite se aplica en el cliente.
- DECISION(#173): el peor estado del día ordena inasistencia, tardanza, justificada y presente; una sesión ya justificada no debe marcar el día como alerta frente a una tardanza sin justificar.
- DECISION(#173): se mantiene `StudentProfileGate`: sin matrícula activa no se consulta el historial, aunque el backend lo permitiría (ver «Pendientes»).
- Filtros: Presentes = `PRESENTE`, Tardanzas = `TARDANZA`, Inasistencias = `INASISTENCIA`, Justificadas = `justified`. El resumen siempre es el del mes completo.
- Notas: entera sin decimales, si no con coma («10,50»); menor que 11 se resalta (`bg-accent-soft text-accent`); sin nota «—» sin color.
- «No disponible» (404 `REPORT_NOT_FOUND` o 409 `REPORT_NOT_PUBLISHED` en libreta o PDF): aviso fijo y recarga única de la lista por bimestre; el segundo fallo muestra el error.
- Mientras carga el mes el resumen muestra un esqueleto (nunca ceros) y el error de un mes se ve dentro de la tarjeta con Reintentar, con la navegación intacta. Un curso sin criterios dice «Sin criterios» y una libreta sin áreas «Sin áreas registradas».
- Una descarga en curso se cancela al cambiar de bimestre; el object URL se libera en el siguiente ciclo. Los mensajes son propios, nunca el texto del servidor.

## Mocks temporales
`src/mocks/http/fixtures/alumno.ts` simula `report.pdf` con `buildMiniPdf` y las mismas cabeceras que el apoderado; `report` y `report.pdf` comparten la validación
(404 `REPORT_NOT_FOUND`, 409 `REPORT_NOT_PUBLISHED`, 400 con id inválido, 403 para DOCENTE y APODERADO).

## Pruebas
`tests/studentAttendanceReportAdapters.test.ts` (adaptadores y servicio del PDF), `tests/alumnoAsistenciaCalificaciones.test.tsx` (render, navegación, estados, descarga),
`tests/studentPortalFixtures.test.ts` (fixtures).

## Pendientes
- [ ] Issue de seguimiento por publicar: ALUMNO-HISTORIAL-SIN-MATRICULA (sin número aún): el backend permite consultar `attendance` y `bimesters` con historial, pero el Gate lo oculta.
- [ ] Materiales (#52) y mensajes (#187) del alumno siguen con datos de demostración; `src/lib/api.ts` y `coraula_token` se retiran en #176.
