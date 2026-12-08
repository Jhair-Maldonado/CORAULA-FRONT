# Mensajería supervisada (portales docente, apoderado y alumno)

## Objetivo
Reemplaza los chats simulados por la API real `/api/v1/me/conversations` (FRONT #187, parte de #176; backend `docs/messaging-conversations.md` y `docs/messaging-moderation.md`, RFC-2026-028). Docente y apoderado inician conversaciones; docente, apoderado y alumno leen, responden y reportan mensajes. Cada conversación trata sobre un alumno y reúne al docente, al apoderado principal y, si se marca «Incluir al alumno», al alumno (hilo compartido). La supervisión de la Dirección (`/administrador/mensajeria`) la cubre FRONT #188: ver `docs/modulos/admin-mensajeria.md`.

## Rutas
- `/docente/chat` -> `VistaChatDocente`: lista única con filtro «Todas / Con alumno / Solo apoderado», hilo, «Nueva conversación», «Reportar al Director» y «Registrar incidencia».
- `/padre/mensajeria` -> `ChatPadre`: conversaciones con el docente y el hijo, hilo, «Reportar» y «Nueva conversación».
- `/alumno/mensajes` -> `VistaMensajesAlumno`: sus conversaciones, responder y reportar. Sin «Nueva conversación»; `src/app/alumno/layout.tsx` ya no muestra el aviso de módulo en construcción en esta ruta.

## Componentes principales
- `src/components/mensajeria/AvisoHorarioMensajeria`: «Envío de mensajes de 8:00 a 18:00. No se permiten adjuntos.» y, fuera de horario, el motivo del bloqueo.
- `ModalReportarMensaje`: motivo obligatorio (máx. 500, contador), confirmación «Reporte enviado a la Dirección.», foco gestionado y Escape.
- `ModalNuevaConversacion`: apoderado (hijo + docente) o docente (curso + alumno); asunto opcional (máx. 150), «Incluir al alumno» marcado por defecto y mensaje inicial obligatorio (máx. 2000).
- `BotonReportarMensaje`: «Reportar» / «Reportado» de las vistas del apoderado y del alumno.
- `feature/docente/vistas/chat/ModalReportarIncidencia`: se conserva (RF-21) y ahora recibe el alumno de la conversación; sigue registrando la incidencia real en `POST /v1/teacher/incidents`.

## Estado / hooks
- `useConversations(enabled, role, pollMs)`: lista paginada (20), «Cargar más», `refresh` silencioso, sondeo.
- `useConversationThread(id, enabled, role, pollMs)`: detalle + mensajes, «Cargar anteriores», `send`, `report`, sondeo.
- `useCreateConversation`, `useConversationTargets` (hijos/docentes del apoderado, cursos/alumnos del docente), `useSendingHours` (horario indicativo), `useDialog` (foco y Escape), `useMessagingRole`.

## Servicios
`src/services/messagingService.ts` (todos aceptan `AbortSignal` y validan sin red): `list`, `detail`, `messages`, `create`, `send`, `report`, `guardianStudentTeachers`. `messagingErrorMessage(error, acción)` traduce cada código; nunca muestra el `message` del backend. Adapter puro: `src/adapters/messagingAdapter.ts`. Horario: `src/lib/messagingSchedule.ts`.

## Integración backend (R3)
| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Lista de conversaciones | `subject` o `studentName`, `participants[]` (nombre y rol), `lastMessageAt` | `GET /v1/me/conversations?page&size` |
| Filtro «Con alumno / Solo apoderado» (docente) | existe un participante `ESTUDIANTE` | mismo GET |
| Encabezado del hilo | `subject`, `studentName`, `participants[]` | `GET /v1/me/conversations/{id}` |
| Mensajes | `senderName`, `senderRole`, `content`, `sentAt`, `reportedByMe` (opcional; `reportedOpen` no se lee) | `GET /v1/me/conversations/{id}/messages?page&size` |
| Enviar | `content` (1 a 2000) | `POST /v1/me/conversations/{id}/messages` |
| «Reportar» / «Reportar al Director» | `reason` (1 a 500); «Reportado» = `reportedByMe` del mensaje o ids reportados por mí en esta sesión (tras el 201) | `POST /v1/me/conversations/{id}/messages/{messageId}/reports` |
| «Nueva conversación» | `studentId`, `teacherId` (solo apoderado), `subject`, `includeStudent`, `initialMessage` | `POST /v1/me/conversations` |
| Docentes del hijo (apoderado) | `teacherId`, `fullName`, `courses[]` | `GET /v1/guardian/students/{studentId}/teachers` |
| Hijos del apoderado | `studentId`, `fullName` | `GET /v1/guardian/students` (existente) |
| Cursos y alumnos del docente | `sectionCourseId`, `studentId` | `GET /v1/teacher/courses` y `/{id}/students` (existentes) |
| «Registrar incidencia» (RF-21) | matrícula del alumno | `POST /v1/teacher/incidents` (existente) |

Se retiraron, por no tener campo en el backend: «en línea», no leídos, indicador de lectura, adjuntos, llamada y videollamada, la pestaña Alumnos/Padres, «Docente Tutor» y el contador «3 mensajes nuevos».

## Códigos de error
`MESSAGING_OUTSIDE_HOURS` (409), `MESSAGE_BLOCKED_BY_FILTER` (422), `CONVERSATION_ACCESS_DENIED` y los `*_CONTEXT_NOT_AVAILABLE` / `CONVERSATION_CREATION_FORBIDDEN` (403), `CONVERSATION_NOT_FOUND`, `MESSAGE_NOT_FOUND`, `STUDENT_ENROLLMENT_NOT_AVAILABLE`, `TEACHER_NOT_AVAILABLE` (404), `TEACHER_NOT_ASSIGNED_TO_SECTION`, `GUARDIAN_NOT_PRIMARY_FOR_STUDENT` (403), `PRIMARY_GUARDIAN_UNAVAILABLE`, `STUDENT_ACCOUNT_UNAVAILABLE`, `TEACHER_ACCOUNT_UNAVAILABLE` (409), `MESSAGING_VALIDATION_ERROR` (400), `MESSAGING_INTERNAL_ERROR` (500). Un código solo cuenta con su estado HTTP. El 403 de rol y el 401 llegan sin `code` («No tienes permiso para esta acción.» y «Tu sesión expiró…»). Con el filtro (422) o el horario (409) el texto escrito se conserva en el campo.

## Horario
Envío de 08:00 (incluido) a 18:00 (excluido), America/Lima; la lectura es 24/7. `isWithinSendingHours` solo es indicativo (deshabilita el campo y muestra el aviso, se reevalúa cada 30 s); manda el 409 del backend. Al crear una conversación el mensaje inicial es obligatorio (D5), así que «Iniciar conversación» también se deshabilita fuera de horario.

## Sondeo (D4)
Lista e hilo se actualizan cada 30 s (`MESSAGING_POLL_MS`) solo con `document.visibilityState` distinto de `hidden`, más el botón «Actualizar». Una petición nueva cancela la anterior (`AbortController`); al desmontar se limpian el intervalo y las peticiones. Los mensajes enviados no se muestran de forma optimista: aparecen al confirmarse.

## Permisos
`conversation.read`, `conversation.send` y `message.report` (docente, apoderado, alumno), `conversation.start` (docente, apoderado) y `conversation.teachers` (apoderado) en `src/config/permissions.ts`; las vistas deciden con `useCan`. Ver `docs/permisos.md`.

## Mocks temporales
`src/mocks/http/fixtures/messaging.ts` (modo MOCK): la docente Rosa tiene dos conversaciones (una con alumno, otra solo con apoderado), la apoderada Elena ve esas dos y una tercera con otro docente, y Ana (alumna) comparte la primera con ellas. Términos ficticios `palabraprueba` y «Frase de ejemplo» (422); un envío bloqueado y un reporte crean alertas para la Dirección (ver `docs/modulos/admin-mensajeria.md`). El mock calcula `reportedByMe` por sesión a partir de los reportes abiertos del usuario. `store.messaging.now` es el reloj del horario: por defecto devuelve las 10:00 de Lima del día del store, y en MOCK la interfaz usa el mismo criterio (`defaultMessagingClock`), así la vista es utilizable a cualquier hora con `npm run dev:mock`. Las pruebas lo sustituyen (`store.messaging.now = ...` y `MessagingClockContext`).

## Decisiones técnicas
- DECISION(#187): «mío» se decide por el rol del emisor (cada conversación tiene a lo sumo un participante por rol).
- D1: el apoderado inicia conversaciones con el endpoint de docentes contactables (BACK #194). D2: el chat docente conserva «Reportar al Director» (RF-43) y «Registrar incidencia» (RF-21). D3: lista única con filtro derivado de los participantes. D5: mensaje inicial obligatorio. D6 (revisada por seguridad): «Reportar» no aparece en mensajes propios y «Reportado» ya no se deriva de `reportedOpen`, porque ese campo es true cuando cualquier participante reportó y permitiría deducir al denunciante. DECISION(#188): `reportedByMe` tolerante. El parser no lee ni exige `reportedOpen`; acepta `reportedByMe` booleano, lo trata como false si falta o es null (backend anterior a BACK #196) y rechaza cualquier otro valor. El adapter marca «Reportado» con `reportedByMe` o con el Set local de ids confirmados por el 201 del POST (`useConversationThread`), que queda como respaldo mientras BACK #196 sigue abierto; con BACK #196 el denunciante lo ve también tras recargar y deja de verse cuando el reporte se resuelve. El Set local se descarta al cambiar de conversación. `SECURITY:` en `messagingService.ts` y `messagingAdapter.ts`.
- Un `senderRole` desconocido no invalida la página: el mensaje se pinta sin etiqueta de rol y nunca como propio.
- Los docentes del hijo solo se piden con el permiso `conversation.teachers`.
- El foco de los diálogos (`useDialog`) usa el `data-autofocus` habilitado, si no el primer enfocable y, si no hay, el contenedor (`tabIndex=-1`); tras «Reporte enviado» el foco pasa a «Cerrar».
- El backend no evita reportes duplicados ni reportar mensajes propios; la interfaz solo oculta lo segundo.
- Una conversación ajena responde 403 `CONVERSATION_ACCESS_DENIED` y una inexistente 404 `CONVERSATION_NOT_FOUND` (el mock replica el backend).

## Pendientes
- [ ] Retiro completo de `src/lib/api.ts` (#176).
- [ ] Backend (BACK #196, abierto): emitir `reportedByMe` por usuario en el mensaje y dejar de emitir `reportedOpen`. Hasta entonces «Reportado» depende del Set local tras reportar.
- [ ] Backend: cuando falta la persona de un participante, `ConversationPersistenceAdapter.java` genera «Usuario #id» (en el `fullName` de los participantes y en `senderName`); debería resolverse el nombre real en el servidor.
- [ ] Backend: el mismo adaptador devuelve `studentName = ""` cuando falta la persona del alumno. El frontend, si no hay asunto ni nombre, titula la conversación «Conversación sin título».
- [ ] Sin notificación ni contador de no leídos: el backend no los expone.
