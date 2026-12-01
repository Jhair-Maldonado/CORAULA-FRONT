# Notificaciones (bandeja de entrada)

## Objetivo
Muestra a cada usuario autenticado su bandeja de notificaciones (FRONT #185, RFC-026, backend `docs/notifications.md` de #166 y #167): una campana con el contador de no leídas y su desplegable en la cabecera de los cinco portales, y la bandeja completa en `/padre/avisos`. Solo lectura y marcar como leída. El clic en una notificación **solo la marca como leída**; no navega al recurso (`resource` se ignora a propósito: es una referencia que no concede acceso).

## Rutas
- `/padre/avisos` -> `vistaNotificaciones`: bandeja completa (`NotificationPanel` en modo página) con el filtro «Todas / No leídas». Su título es «Notificaciones».
- Sin ruta propia en los demás portales: la campana vive en `padreNavbar`, `DocenteNavbar`, `alumnoNavbar` (visible en todos los anchos) y `adminSidebar` (ADMINISTRADOR y DIRECTIVO).

## Componentes principales
`src/components/notifications/` (no importan `httpClient` ni tipos `*Api.ts`):
- `NotificationBell`: botón con insignia («9+» desde 10), `aria-label` con el número exacto, `aria-expanded` y desplegable. Escape cierra y devuelve el foco; un clic fuera también cierra. Recibe `triggerClassName` e `icon` para conservar el estilo de cada cabecera, y `placement` (`below` o `beside` para menús laterales). Solo se muestra y consulta con `useCan('notifications.inbox')`.
- `NotificationPanel`: filtro, carga, error con «Reintentar», vacío, 403, lista y «Cargar más». Modo `dropdown` o `page`.
- `NotificationItem`: un `<button>`; icono y tono por tipo y prioridad con tokens de `globals.css`. La prioridad también se dice con texto («Importante», «Urgente»).

## Hook, adapter y servicio
- `useNotifications({ counter, list })` (`src/hooks/useNotifications.ts`): contador, lista paginada, filtro, marca optimista y sondeo.
- `notificationsAdapter` (`src/adapters/notificationsAdapter.ts`): tipo -> etiqueta e icono (respaldo «Aviso»), prioridad -> tono, fecha relativa o `es-PE` en America/Lima, `readAt != null` -> leída, `unreadBadge`.
- `notificationsService` (`src/services/notificationsService.ts`) sobre `httpClient`: `list`, `unreadCount` y `markRead`.

## Integración backend
| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Lista | `content[]` (`title`, `body`, `type`, `priority`, `createdAt`, `readAt`) | `GET /v1/me/notifications?page&size&unreadOnly` |
| Contador de la campana | `totalElements` | `GET /v1/me/notifications?unreadOnly=true&size=1` |
| Marcar como leída | 204 | `PATCH /v1/me/notifications/{id}/read` |

- `page` de 0 a 1 000 000 y `size` de 1 a 100 (la interfaz usa 20); el servicio lo valida antes de salir a la red. Orden del backend: `createdAt` descendente.
- **Contador**: el backend no tiene un endpoint de conteo; se pide una página de un elemento con `unreadOnly=true` y se lee `totalElements`.
- `title` y `body` los redacta el backend; la interfaz no compone textos y no muestra el `id`, `resource.id` ni enums. El `body` se recorta solo visualmente (`line-clamp-2`) en el desplegable; en `/padre/avisos` se muestra entero.
- Errores: `404 NOTIFICATION_NOT_FOUND` (ajena o inexistente) se traduce a «La notificación ya no está disponible» y se retira de la lista; `400 NOTIFICATION_INVALID_REQUEST`; `401` y `403` llegan sin `code`. Nunca se muestra el `message` del servidor.
- Tipos: `ACTIVITY_PUBLISHED`, `MATERIAL_PUBLISHED`, `ATTENDANCE_RECORDED`, `INCIDENT_REGISTERED`, `JUSTIFICATION_DECIDED`, `GRADE_DEADLINE_APPROACHING`, `BIMESTER_REPORT_PUBLISHED` (libreta), `GRADUATION`, `EARLY_WARNING_DETECTED` y `SECURITY_ALERT`. Un tipo desconocido se muestra como «Aviso».

## Sondeo del contador
- Cada 60 s (`NOTIFICATIONS_POLL_MS`) y solo si `document.visibilityState` no es `hidden`.
- Se actualiza además al montar, al abrir el panel (`reload`), al marcar como leída y cuando otra campana emite el evento `notifications:changed`.
- Un `401` o `403` lo detiene definitivamente (el `401` ya dispara la salida global de sesión). Un fallo transitorio conserva el último valor.
- Una petición nueva cancela la anterior (`AbortController`); al desmontar se limpia el temporizador.

## Cargar más con «No leídas»
Al marcar una notificación el servidor achica el conjunto de no leídas, así que «Cargar más» no usa la página siguiente sino el desplazamiento real (cantidad de no leídas mostradas) con un tamaño que lo divida (DECISION(#185)). Una respuesta de lista o de «Cargar más» no revive como sin leer las que se están marcando o ya se marcaron. «Cargar más» se cancela al cambiar de filtro o desmontar.

## Marcar como leída
El cambio es optimista: la notificación pasa a leída y el contador baja de inmediato. Si el `PATCH` falla se revierte y se avisa; con `404 NOTIFICATION_NOT_FOUND` se retira de la lista. Marcar una ya leída no llama al backend (el endpoint es idempotente).

## Permisos
`notifications.inbox` en `src/config/permissions.ts`: los cinco roles, con `GET` y `PATCH /api/v1/me/notifications` en `ACTION_ENDPOINTS`. `tests/permissions.test.tsx` lo valida contra `tests/fixtures/permisos-matriz.yaml`.

## Mocks temporales
`src/mocks/http/fixtures/notifications.ts` (modo MOCK): bandejas ficticias por rol en el store (APODERADO: asistencia, incidencia, justificación y libreta; ESTUDIANTE: actividad, material y libreta; DOCENTE: plazo de notas y justificación; ADMINISTRADOR: alerta de seguridad; DIRECTIVO: una justificación leída). La paginación, `unreadOnly` y el `PATCH` operan sobre el store. Los títulos y el cuerpo replican los textos del catálogo del backend.

## Decisiones técnicas
- DECISION(#185): sondeo y no tiempo real; el backend no ofrece push ni conteo.
- DECISION(#185): la campana también va en ADMINISTRADOR y DIRECTIVO (los cinco roles tienen bandeja).
- DECISION(#185): el portal del alumno tiene una sola campana (en `alumnoNavbar`, visible en móvil y escritorio); se retiró la de la barra móvil de `alumnoSidebar`, que no hacía nada y duplicaba el sondeo.
- El módulo `notificaciones` se registra en `GUARDIAN_MODULOS_CON_BACKEND`: `/padre/avisos` ya no muestra el aviso de módulo simulado.
- Se eliminó el centro de comunicados simulado (`comunicadoModal`, `getComunicados`, `marcarComunicadoLeido`, `firmarComunicado`, `MOCK_COMUNICADOS`): el backend no tiene comunicados ni firmas.

## Pendientes
Fuera de alcance de #185: un endpoint de conteo, «marcar todas como leídas» y navegar al recurso (`resource`; ver #143, `accessUntil`). Mientras tanto el contador se calcula con `totalElements` de `unreadOnly=true&size=1`.
