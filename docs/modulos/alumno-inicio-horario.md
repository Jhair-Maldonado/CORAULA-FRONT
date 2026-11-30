# Módulo Alumno: inicio y horario

## Objetivo
Inicio (`/alumno`) y horario semanal (`/alumno/horario`) del estudiante con datos reales de `/api/v1/student/*` (B#140).
El diseño es el de siempre; solo cambia la fuente de datos. Issues FRONT #171 y #172.

## Rutas
- `/alumno` -> `VistaPrincipalAlumno`: perfil, cuatro indicadores, gráfico de notas por curso y clases que quedan hoy.
- `/alumno/horario` -> `VistaHorarioAlumno`: grilla Lun a Vie, clase actual o siguiente y siguientes clases de hoy.

## Componentes principales
- `StudentProfileGate`: puerta de ambas vistas. Con el perfil en 404 (`STUDENT_NOT_FOUND` o `STUDENT_NOT_ENROLLED`) muestra
  «No tienes una matrícula activa» sin Reintentar y no monta la vista, así que no se pide ningún otro endpoint.
- `KpiCard`: indicador del inicio (esqueleto, error con Reintentar o dato).

## Estado/contexto
Usa `StudentProfileProvider` / `useStudentProfile` (FRONT #32): `student` (respuesta de `/student/me`) y `view` (textos de presentación).
Las vistas no vuelven a pedir `/me`.

## Servicios
`studentPortalService` (`src/services/student/studentPortalService.ts`), sin ids de alumno en la URL (la identidad sale del JWT):
- `schedule()` -> `GET /v1/student/schedule`.
- `attendance(from, to, expectedStudentId)` -> `GET /v1/student/attendance?from&to` (ambos obligatorios, hasta 92 días).
- `publishedBimesters()` -> `GET /v1/student/bimesters/published`, la más reciente primero.
- `report(bimesterId, expectedStudentId)` -> `GET /v1/student/bimesters/{id}/report` (404 `REPORT_NOT_FOUND`, 409 `REPORT_NOT_PUBLISHED`).
- `sectionCourses()` -> `GET /v1/student/section-courses`.

`studentErrors.ts` traduce códigos y estados a mensajes propios; nunca se muestra el texto del servidor.

## Integración backend
Adaptadores puros: `studentScheduleAdapter` (grilla, turno, clase actual/siguiente) y `studentHomeAdapter` (indicadores y gráfico).
Hooks: `useStudentSchedule`, `useStudentHome` (cuatro consultas independientes: cada tarjeta tiene su error y su Reintentar) y
`useStudentCard` (estado de una consulta, con `AbortController`).

| Elemento | Campo | Endpoint |
|---|---|---|
| Subtítulo, «Horario oficial» | `level`, `grade`, `sectionName` | `/me` |
| «Año Académico», filtro Periodo | `academicPeriodName` | `/me` |
| Filtro Estudiante | `fullName` | `/me` |
| Última libreta publicada | `name`, `academicPeriodName`, `publishedAt` de `published[0]` | `/bimesters/published` |
| Gráfico de notas | `courses[].name`, `courses[].grade` (los `null` no se grafican) | `/bimesters/{id}/report` |
| Asistencia del mes | `summary.present/total/late`, `records[].status/justified` (día 1 a hoy, Lima) | `/attendance` |
| Clase actual o siguiente, clases de hoy | `courseName`, `teacherName`, `day`, `startTime`, `endTime`, `classroom` | `/schedule` |
| Cursos inscritos | cantidad de elementos | `/section-courses` |
| Grilla, turno, Próxima Clase, Siguientes Clases | bloques de horario | `/schedule` |

Reglas: clase actual = bloque de hoy con inicio ≤ ahora < fin (reloj de Lima, tick de 60 s); siguiente = primer bloque de hoy que empieza
después o, si no, el primero del siguiente día de lunes a viernes con bloques (hasta 7 días). Sin docente: «Sin docente asignado»; sin aula: se omite la fila.

## Mocks temporales
`src/mocks/http/fixtures/alumno.ts` simula las seis rutas con el store compartido (horario, asistencia, publicaciones, cursos).
El fixture simplifica: sin matrícula activa todas las rutas dan 404 `STUDENT_NOT_ENROLLED`, mientras el backend sí permite historial en `attendance` y `bimesters`.
`/attendance` respeta `from`/`to` y responde 400 (`VALIDATION_ERROR`, `DATE_RANGE_INVALID`, `DATE_RANGE_TOO_LONG`).

## Decisiones técnicas
- DECISION(#171): los feriados no se consideran en «siguiente clase».
- No se calcula un promedio general ni un porcentaje de asistencia: el DTO de libreta no trae promedio general; se muestran conteos y notas por curso.
- La línea de referencia del gráfico usa el umbral del backend (nota menor que 11 en riesgo), no el 12 del diseño anterior.
- La carga independiente por tarjeta reemplaza un `Promise.allSettled` único: permite reintentar solo la tarjeta que falló.
- El aviso «Módulo en construcción» sigue en materiales y mensajes (layout, por ruta).

## Pendientes
- [x] Asistencia y calificaciones pasaron a datos reales (#173, #174; ver `alumno-asistencia-calificaciones.md`).
- [ ] Materiales (#52) y mensajes (#187) del alumno siguen con datos de demostración; `src/lib/api.ts` se retira en #176.
- [x] El perfil expone `reload()` y `failureStatus`: el error de perfil tiene Reintentar y mensaje propio para 401/403.
- [ ] El perfil no distingue `STUDENT_NOT_FOUND` de `STUDENT_NOT_ENROLLED` (ambos son `notFound`): la vista usa un solo texto.
