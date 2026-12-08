# Administrador · Supervisión de mensajería

## Objetivo
Pantalla «Mensajería — Supervisión» del portal de Dirección (FRONT #188, parte de #176; backend `docs/messaging-moderation.md`). El ADMINISTRADOR revisa los mensajes que los usuarios reportaron, las alertas de mensajería (intentos bloqueados por el filtro y mensajes reportados), administra la lista de términos filtrados y puede leer una conversación con un motivo que queda auditado. DIRECTIVO, DOCENTE, APODERADO y ESTUDIANTE no la ven ni la consultan. Reemplaza al chat administrativo simulado (`chatAdministrativo.tsx`, `src/data/mockChat.ts` y `src/types/chat.ts` se eliminaron).

## Rutas
- `/administrador/mensajeria` -> `feature/admin/vistas/(sistema)/mensajeria/vistaSupervisionMensajeria.tsx` (la página solo renderiza la vista). Ítem «Mensajería» del menú Sistema, con la acción `messagingModeration.read` y sin contador (D6).

## Componentes principales
- `vistaSupervisionMensajeria`: `useCan` de las cuatro acciones antes de cualquier retorno; sin `messagingModeration.read` muestra «No tienes acceso a la supervisión de mensajería.» y no hace peticiones. Pestañas Reportes / Alertas / Términos (esta última solo con `messagingTerm.manage`); cada pestaña se monta solo mientras está abierta y recarga al volver a ella.
- `component/tablaReportes` y `component/tablaAlertas`: filtro Abiertos / Resueltos / Todos (D5), carga, error con «Reintentar» (sin él en 403), vacío por filtro y paginación Anterior/Siguiente.
- `component/listaTerminos`: alta con validación y mensaje de duplicado, y baja con confirmación.
- `component/modalLecturaSupervisada`: lectura de solo lectura (D3), ver abajo.
- `src/components/mensajeria/ModalMotivo`: `FormularioMotivo` (motivo obligatorio de 1 a 500, contador) y `ModalMotivo` (diálogo con `useDialog`) para resolver.

## Estado / hooks
- `useMessagingReports(canRead)` y `useMessagingAlerts(canRead)` (`src/hooks/useMessagingModeration.ts`): filtro, página, `reload`, `resolve(acción, motivo)` y `AbortController` por consulta. Sin `canRead` no llaman a nada.
- `useForbiddenTerms(canRead)`: lista, `add`, `remove`.
- `useSupervisedConversation(conversationId, highlightMessageId)`: no pide nada al montarse; solo `start(motivo)` y `loadOlder()` (acciones del usuario) llaman al servicio. Sin sondeo. El motivo vive en una referencia en memoria mientras el modal está abierto y se descarta al cerrarlo (D3).

## Servicios
`src/services/management/managementMessagingService.ts` (todos aceptan `AbortSignal`; validan sin red ids, lista blanca de `status` y `type`, paginación, motivo de 1 a 500 y término de 1 a 100 tras recortar): `listTerms`, `addTerm`, `deleteTerm` (204), `listReports`, `resolveReport`, `listAlerts`, `resolveAlert` y `supervise`. Verifican la forma de cada vista, la coherencia de página, el filtro aplicado, los ids únicos y que `supervise` devuelva la conversación pedida con mensajes de esa conversación. `managementMessagingErrorMessage(error, acción)` traduce cada código con su estado HTTP; nunca muestra el `message` del backend y un 409 sin `code` conocido es genérico. Adapter puro: `src/adapters/managementMessagingAdapter.ts` (reutiliza `toThreadHeader` y `toThreadMessages` del chat).

## Integración backend (R3)
Base `/api/v1/management/messaging`, todo `@PreAuthorize ADMINISTRADOR`.

| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Reportes: fecha | `createdAt` (Lima, `dd/MM/yyyy HH:mm`) | `GET /reports?status&page&size` |
| Reportes: motivo | `reason` | ídem |
| Reportes: estado | `status` traducido (Abierto / Resuelto) | ídem |
| Reportes: resolución | `resolutionReason` y `resolvedAt` | ídem |
| Filtro Abiertos / Resueltos / Todos | `status=OPEN`, `status=RESOLVED`, sin parámetro | query de reportes y alertas |
| «Resolver reporte» | `reason` (1 a 500) | `POST /reports/{id}/resolve` |
| Alertas: fecha, tipo, detalle, estado | `createdAt`, `type` (Término bloqueado / Mensaje reportado), `detail`, `status` | `GET /alerts?status&type&page&size` |
| «Resolver alerta» (término bloqueado o mensaje reportado sin reporte, abierta) | `reason` (1 a 500) | `POST /alerts/{id}/resolve` |
| «Leer conversación supervisada» | `conversationId` (de la fila; null deshabilita la acción) | `POST /conversations/{id}/supervise?page&size` con `{reason}` |
| Lectura: participantes y asunto | `conversation.participants[]`, `subject`, `studentName` | ídem |
| Lectura: mensajes | `messages.content[]` (más recientes primero; se pintan en orden ascendente) | ídem |
| Mensaje resaltado | `messageId` del reporte o de la alerta de mensaje reportado | ídem |
| Términos | `term`, `createdAt` | `GET /terms` |
| Agregar / eliminar término | `term` (1 a 100) / `id` | `POST /terms` (201) y `DELETE /terms/{id}` (204) |

Cada petición enviada desde la vista lleva el rol ADMINISTRADOR; la matriz de permisos ya contiene las ocho entradas.

## Auditoría por página
Cada llamada a `supervise` registra `CONVERSATION_SUPERVISED` con el motivo; no es idempotente. Por eso: el modal no pide nada hasta que el usuario envía el motivo, «Cargar anteriores» avisa que cada página queda auditada y reenvía el mismo motivo, y no hay sondeo ni recarga automática. El mock guarda cada lectura en `store.messaging.supervisions`.

## Códigos de error
`MESSAGING_VALIDATION_ERROR` (400), `FORBIDDEN_TERM_NOT_FOUND`, `REPORT_NOT_FOUND`, `ALERT_NOT_FOUND`, `CONVERSATION_NOT_FOUND` (404), `DUPLICATE_FORBIDDEN_TERM`, `REPORT_ALREADY_RESOLVED`, `ALERT_ALREADY_RESOLVED` (409), `USER_CONTEXT_NOT_AVAILABLE` (403) y `MESSAGING_INTERNAL_ERROR` (500). Un código solo cuenta con su estado HTTP; el 403 por rol llega sin `code`.

| Situación | Mensaje |
|---|---|
| 409 término repetido | Ese término ya está en la lista. |
| 409 reporte / alerta ya resuelto | El reporte ya fue resuelto. Actualiza la lista. / La alerta ya fue resuelta. Actualiza la lista. |
| 404 reporte / alerta / conversación / término | El reporte ya no está disponible. / La alerta ya no está disponible. / La conversación ya no está disponible. / El término ya no existe. |
| 400 | Revisa los datos e intenta nuevamente. |
| 401 | Tu sesión expiró. Vuelve a iniciar sesión. |
| 403 | No tienes permiso para esta acción. (sin «Reintentar») |
| 500 u otro, 409 sin código | «No se pudieron cargar los reportes / las alertas / los términos», «No se pudo resolver el reporte / la alerta», «No se pudo agregar / eliminar el término», «No se pudo abrir la conversación». Intenta nuevamente. |
| Sin respuesta | No se pudo conectar con el servidor. Intenta nuevamente. |

## Mocks temporales
`src/mocks/http/fixtures/messaging.ts` (modo MOCK; `shared.ts` no cambió): ocho rutas `/v1/management/messaging/*` con roles `['ADMINISTRADOR']` y los errores del contrato. Siembra: un reporte abierto (de otro docente, sobre un mensaje de Elena) y uno resuelto; cuatro alertas (mensaje reportado abierta y resuelta, término bloqueado con conversación y término bloqueado sin conversación, esta al crear una conversación) y dos términos (`palabraprueba` y «Frase de ejemplo»). Un envío bloqueado crea una alerta BLOCKED_TERM (`conversationId` null si fue al crear la conversación); reportar crea el reporte y una alerta MESSAGE_REPORTED; resolver un reporte cierra su alerta; resolver una alerta no toca el reporte. El filtro de envío usa los términos activos por su forma normalizada.

## Decisiones técnicas
- D1 (DECISION(#188), `managementMessagingAdapter.ts`): la bandeja muestra lo mínimo que entrega el backend (fecha, motivo o detalle, estado, tipo y la acción de leer); no muestra quién reportó ni quién escribió, porque las vistas solo traen ids de usuario.
- D2: en una alerta de mensaje reportado la acción es «Resolver reporte» (`POST /reports/{reportId}/resolve`, que cierra también la alerta); «Resolver alerta» aplica al término bloqueado y también a una alerta de mensaje reportado sin reporte (huérfana) que siga abierta.
- D3: la lectura supervisada es un modal dentro de la misma vista. Paso 1: motivo obligatorio y aviso «Esta lectura queda registrada en la auditoría con tu motivo. Cada página que consultes también se registra.». Paso 2: participantes, burbujas de solo lectura, mensaje reportado resaltado con la marca de texto «Mensaje reportado» (no solo color), aviso si no está entre los cargados y sin caja de envío. El motivo solo existe en memoria mientras el modal está abierto.
- D3b: mientras la lectura está en curso no se puede cerrar (X, «Cancelar» y Escape quedan inertes) y el aviso de auditoría indica que la lectura se registra al enviarla aunque se cierre la ventana. Con 403 o 404 el modal muestra solo el mensaje y «Cerrar». El foco pasa al título al aparecer el hilo y «Cargar anteriores» usa `aria-disabled` para no perderlo.
- D4: «Cargar anteriores» está permitido y reenvía el mismo motivo, con aviso de que cada página se audita.
- Alertas huérfanas: en V44 `alerta_mensajeria.conversacion_id` es ON DELETE CASCADE (la alerta se borra con la conversación); solo `reportId` y `messageId` pasan a null (ON DELETE SET NULL) cuando la retención borra el mensaje y su reporte, así que una alerta MESSAGE_REPORTED puede llegar con esos campos en null. El servicio las acepta, y tolera también `conversationId` null como defensa (y porque BLOCKED_TERM al crear una conversación no tiene conversación); sin `reportId` la acción es «Resolver alerta» (solo si está abierta) y sin `conversationId` no se ofrece la lectura supervisada.
- Un término filtrado debe tener al menos una letra o número (validación local).
- D5: el filtro predeterminado de Reportes y Alertas es «Abiertos»; también «Resueltos» y «Todos».
- D6: el ítem del menú no lleva contador.
- Una alerta de término bloqueado sin conversación (el bloqueo ocurrió al crear una conversación) no ofrece la lectura supervisada.
- Un mensaje reportado puede no estar en la primera página (50 mensajes): se avisa y se puede cargar anteriores.
- Solo tokens de `globals.css`; se descartó el fondo `#efeae2` del chat simulado (R7).

## Pendientes
- [ ] Backend: las vistas de reporte y alerta solo traen ids de usuario. Para mostrar quién reportó, quién escribió, un extracto del mensaje y el asunto o el alumno, hacen falta nombres y contexto en `MessageReportView` y `MessagingAlertView` (D1).
- [ ] Backend: `POST /alerts/{id}/resolve` en una alerta MESSAGE_REPORTED no resuelve el reporte; por eso la interfaz ofrece «Resolver reporte» en esos casos. Definir si resolver la alerta debe cerrar también el reporte.
- [ ] Backend (BACK #196): `reportedByMe` en el mensaje (ver `docs/modulos/mensajeria.md`).
- [ ] Sin contador de alertas abiertas en el menú (D6): el backend no ofrece un total sin paginar.
