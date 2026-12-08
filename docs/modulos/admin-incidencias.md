# Administrador · Bandeja de incidencias

## Objetivo
Pantalla «Incidencias» del portal de Dirección (FRONT #209, SOL-010): el ADMINISTRADOR consulta las incidencias disciplinarias que registran los docentes, con filtros por sección, gravedad y rango de fechas, y abre el detalle de cada una. Solo lectura. DIRECTIVO, DOCENTE, APODERADO y ESTUDIANTE no la ven ni la consultan.

## Rutas
- `/administrador/incidencias` -> `feature/admin/vistas/(administrativo)/incidencias/vistaBandejaIncidencias.tsx` (la página solo renderiza la vista).

## Componentes principales
- `vistaBandejaIncidencias`: `useCan('incident.read')` antes de cualquier retorno; sin permiso muestra «No tienes acceso a la bandeja de incidencias.» y no hace peticiones. Tabla, estados de carga, vacío y error, y paginación Anterior/Siguiente con total.
- `component/filtrosIncidencias`: sección y gravedad (con «Todas»), fechas Desde/Hasta, «Aplicar» y «Limpiar». El error del rango usa `aria-invalid` y `aria-describedby`.
- `component/modalDetalleIncidencia`: foco gestionado, Escape, estados de carga, error con «Reintentar» y 404.

## Estado/contexto
`useManagementIncidents(canRead)` (`src/hooks/useManagementIncidents.ts`): filtros editables frente a aplicados, `apply`, `clear`, `goToPage`, `reload`, `AbortController` por consulta y carga de secciones en paralelo. Sin `canRead` no llama a nada. `useIncidentDetail(id, labels)` alimenta el modal.

## Servicios
- `managementIncidentsService.list(query, signal)`: `GET /v1/management/incidents`. Valida sin red (ids positivos, gravedad, fechas reales, `from <= to`, `page >= 0`, `size` 1..100), envía solo la lista blanca y verifica que la página sea coherente (página y tamaño, ids únicos, gravedad y sección iguales al filtro).
- `managementIncidentsService.detail(id, signal)`: `GET /v1/management/incidents/{id}`.
- `managementIncidentErrorMessage` / `managementIncidentHttpStatus`: mensajes propios; nunca se muestra el `message` del backend.
- `managementIncidentsAdapter` (puro): fila, detalle, filtros y consulta.
- Secciones: `sectionsService.list()` y `academicPeriodsService.list()` (ya existentes).

## Integración backend
Contrato: `docs/management-incidents.md` del backend (@ 1540646). Roles: ADMINISTRADOR (matriz). Acción de UI: `incident.read` en `src/config/permissions.ts`.

| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Fecha y hora | `occurredAt` (Lima, `dd/MM/yyyy HH:mm`) | `GET /v1/management/incidents` |
| Estudiante | `studentName` y `studentCode` («Sin código» si es nulo) | ídem |
| Sección | `sectionId` resuelto con las etiquetas de `GET /v1/management/sections` («Sección no disponible» si no se encuentra) | ídem |
| Docente | `teacherName` | ídem |
| Gravedad | `severity` traducida (Leve, Moderada, Grave) | ídem |
| Lugar | `location` | ídem |
| Filtro Sección / Gravedad | `sectionId` / `severity` | query de la lista |
| Filtro Desde / Hasta | `from` / `to` | query de la lista |
| Paginación | `page`, `size` (20), `totalElements`, `totalPages` | ídem |
| Detalle: descripción | `description` | `GET /v1/management/incidents/{id}` |
| Detalle: acciones tomadas | `actionsTaken` («Sin acciones registradas» si es nulo) | ídem |
| Detalle: registrada el | `createdAt` (Lima) | ídem |

Nota de fechas: `from` y `to` son `LocalDate` (`YYYY-MM-DD`) inclusivas en America/Lima. Se envía el valor del `<input type="date">` tal cual, sin convertir a Instant. No se usan `dateFrom`/`dateTo` (nombres del contrato del docente).

Códigos de error (`{error, message, code}`): 400 `INCIDENT_VALIDATION_ERROR`, 404 `INCIDENT_NOT_FOUND`, 500 `INCIDENT_INTERNAL_ERROR`, y 401/403 de los manejadores globales.

| Situación | Mensaje |
|---|---|
| 400 lista | Revisa los filtros: sección, gravedad y rango de fechas. |
| 400 detalle | La incidencia solicitada no es válida. |
| 401 | Tu sesión expiró. Vuelve a iniciar sesión. |
| 403 | No tienes permiso para consultar las incidencias. (sin «Reintentar») |
| 404 detalle | La incidencia ya no está disponible. |
| 500 u otro | No se pudieron cargar las incidencias. / No se pudo cargar la incidencia. Intenta nuevamente. |
| Sin respuesta | No se pudo conectar con el servidor. Intenta nuevamente. |
| Vacío | No hay incidencias registradas. / No hay incidencias que coincidan con los filtros. |

## Mocks temporales
`GET /v1/management/incidents` y `GET /v1/management/incidents/:id` en `src/mocks/http/fixtures/admin.ts`, con los datos de `store.incidents` (`shared.ts`): sección 10 con tres incidencias, sección 12 con una GRAVE y una MODERADA, y sección 11 sin incidencias (estado vacío). Replican los 400 y el 404 del backend.

## Decisiones técnicas
- DECISION(#209): el selector de sección muestra solo las secciones del periodo vigente (como el dashboard); la columna «Sección» se resuelve con todas las secciones disponibles, porque una incidencia puede ser de un periodo anterior. Si falla la carga de secciones, el filtro queda deshabilitado con aviso y la lista sigue funcionando.
- `SEVERITY_STYLE` de `guardianIncidentsAdapter` se exporta y se reutiliza para insignias consistentes con el portal del apoderado.
- Solo tokens de `globals.css`.

## Pendientes
- [ ] Filtro por estudiante (`studentId` ya lo admite el servicio y el contrato; la interfaz aún no lo ofrece).
