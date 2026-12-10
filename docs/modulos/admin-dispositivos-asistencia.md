# Administrador y Docente: dispositivos de asistencia y lecturas del lector

## Objetivo
Cubrir el frontend de BIO-SIM-GESTION (FRONT #184):
- **Dirección (ADMINISTRADOR):** listar, emparejar y revocar los dispositivos de asistencia por sección. Reemplaza la pantalla «Huella Digital».
- **Docente:** tarjeta «Lecturas del lector» en la asistencia de cada sesión, con intentos, fallos y tiempo de respuesta frente a las metas del backend.

El indicador del estado del lector y el botón de contingencia directa del docente **no** están en este alcance (ver Pendientes).

## Rutas
- `/administrador/dispositivos` -> `VistaDispositivosAsistencia`. Solo ADMINISTRADOR (`attendanceDevice.manage`); un DIRECTIVO ve «No tienes permiso…» y no se hace ninguna petición. El ítem del menú «Dispositivos de asistencia» (sección Sistema) solo se muestra con esa acción.
- `/docente/asistencia` -> `vistaAsistenciaDocente`, con la tarjeta `TarjetaLecturasLector` bajo el selector de sesión.
- Se eliminó `/administrador/registroHuella` sin redirección (D6 de #184).

## Componentes principales
- `feature/admin/vistas/(sistema)/dispositivos/vistaDispositivosAsistencia.tsx`: encabezado con «Actualizar» y «Emparejar dispositivo», tabla (Nombre, Sección, Estado, Conexión, Último latido, Emparejado el, Revocado el, Acción) y tres diálogos: emparejar (sección y nombre de hasta 100 caracteres, aviso no bloqueante si la sección ya tiene un dispositivo activo), código de un solo uso (con «Copiar») y confirmación de revocación.
- `DialogoDispositivo.tsx`: modal accesible (foco al abrir y al cerrar, Tab atrapado, Escape, `aria-busy`).
- `estilosDispositivos.tsx`: clases con tokens y `ErrorNotice` («Reintentar»).
- `feature/docente/vistas/asistencia/TarjetaLecturasLector.tsx`: estados cargando, sin lecturas, sesión no abierta (informativo), error con «Reintentar» y datos.

## Estado/contexto
- `useAttendanceDevices(canManage)`: carga dispositivos y secciones en paralelo, recarga tras emparejar o revocar (y ante un 404 al revocar) y expone `reload` para «Actualizar». Candados síncronos contra el doble envío. Sin sondeo (D5). Si las secciones fallan, la tabla funciona y se avisa que no se puede emparejar.
- `useTeacherAttendanceMetrics(sectionCourseId, scheduleId, date, canRead)`: no llama sin sesión (`scheduleId` nulo), sin fecha o sin permiso; cancela consultas obsoletas; 409 `ATTENDANCE_SESSION_CLOSED` -> `closed`.

## Servicios
- `attendanceDevicesService.list(signal)` -> `GET /v1/management/attendance-devices` (todos, incluidos revocados, sin paginar).
- `attendanceDevicesService.pair({ sectionId, name })` -> `POST /v1/management/attendance-devices` (201 `{ device, deviceToken }`, `Cache-Control: no-store`). Lista blanca `{ sectionId, name }`; valida sin red sección entera positiva y nombre de 1 a 100 caracteres.
- `attendanceDevicesService.revoke(id)` -> `POST /v1/management/attendance-devices/{id}/revoke` (204, idempotente).
- `attendanceDeviceErrorMessage(error, action)`: 400, 403 (`FORBIDDEN_ACTION_MESSAGE` en escrituras), 404 y red con texto propio; nunca el `message` ni el cuerpo del backend.
- `teacherAttendanceService.getMetrics(sc, scheduleId, date, signal)` -> `GET /v1/teacher/section-courses/{id}/attendance/metrics?scheduleId=&date=` (ojo: `section-courses`, no `courses`). `teacherAttendanceMetricsFailure(error)` clasifica el error.

## Origen de cada dato (R3)
| Elemento de UI | Campo del backend | Endpoint |
|---|---|---|
| Nombre | `name` | `GET /management/attendance-devices` |
| Sección | `sectionId` resuelto con el mapa id -> «5° grado · Primaria · Sección A» (desconocida -> «Sección no disponible») | `GET /management/attendance-devices` + `GET /management/sections` |
| Estado «Activo» / «Revocado» | `state` (`ACTIVE`/`REVOKED`) | `GET /management/attendance-devices` |
| Conexión «Conectado» / «Sin señal» / «Pendiente de activar» (revocado -> «—») | `online` (calculado por el backend); activo con `lastHeartbeat` nulo -> «Pendiente de activar» | `GET /management/attendance-devices` |
| Último latido (null -> «Sin latidos») | `lastHeartbeat` | `GET /management/attendance-devices` |
| Emparejado el / Revocado el | `pairedAt`, `revokedAt` (es-PE, hora de Lima) | `GET /management/attendance-devices` |
| Quién lo emparejó | `pairedBy` es solo un id de usuario: se omite (R8) | — |
| Código del dispositivo (un solo uso) | `deviceToken` | `POST /management/attendance-devices` |
| «Lecturas del lector»: «12 lecturas · 1 fallida (8,3 %)» | `attempts`, `failures`, `failurePercent` | `GET /teacher/section-courses/{id}/attendance/metrics` |
| «p95 1,2 s» (menos de 1 s: «850 ms») | `latencyP95Ms` | ídem |
| Chips «Cumple KPI» / «Fuera de KPI» | `failureTargetMet`, `latencyTargetMet` (los evalúa el backend) | ídem |
| «Sin lecturas del lector» | `attempts === 0` o valores nulos | ídem |

No se muestran métricas en Dirección (D4). El endpoint `GET /management/section-courses/{id}/attendance/metrics` existe pero no tiene vista.

## Integración backend
- Metas del backend: fallos menores de 2,0 % y p95 de 2000 ms o menos; el cliente solo traduce los booleanos.
- Errores de métricas: 409 `ATTENDANCE_SESSION_CLOSED` -> «La sesión no está abierta…» (informativo); 403 (sin `code` estable: se decide por el estado) y 404 «Sesión no disponible» -> error con «Reintentar»; 400 y red también.
- Errores de dispositivos: 400 de validación; 404 «Sección no disponible» al emparejar y «Dispositivo no disponible» al revocar.
- Permisos (`src/config/permissions.ts`): `attendanceDevice.manage` [ADMINISTRADOR] con los tres endpoints y `attendanceMetrics.read` [DOCENTE]. La matriz de pruebas (`tests/fixtures/permisos-matriz.yaml`, @5811a18) no cambió.

## Mocks temporales
`src/mocks/http/fixtures/shared.ts` siembra tres dispositivos ficticios (activo conectado, activo sin señal, revocado). `fixtures/admin.ts` responde la lista, el alta (código ficticio de 43 caracteres `MOCK-TOKEN-NO-REAL-` + id con ceros (`mockDeviceToken`, FRONT #183), `Cache-Control: no-store`, 400 y 404) y la revocación en memoria (idempotente, 404). `fixtures/docente.ts` responde las métricas: horario 401 con 12 lecturas fuera de meta, 402 sin lecturas y el resto dentro de meta; además 400, 403 (curso de otro docente), 404 y 409 (fecha sin clase).

## Decisiones técnicas
- DECISION(#184): la conexión usa `online` del backend (ACTIVE y último latido en los últimos 90 s). El cliente no recalcula con su reloj. El futuro endpoint del docente para el indicador del lector usará el mismo umbral de 90 s, no el de 2 minutos de la especificación anterior (comentario DECISION en `attendanceDevicesAdapter.ts`).
- DECISION(#184): se retira «Huella Digital» (datos aleatorios en la vista, sin backend). No se redirige la ruta antigua.
- DECISION(#184): el código del dispositivo es de un solo uso. Vive únicamente en el estado del diálogo y se descarta al cerrarlo; no se guarda en storage, URL ni consola, y los errores del servicio nunca lo incluyen. Si el portapapeles falla, se pide copiar el texto a mano. SECURITY: la respuesta lleva `Cache-Control: no-store`.
- DECISION(#184): refresco manual con «Actualizar»; sin sondeo.
- DECISION(#184): el selector de emparejar ofrece solo las secciones activas del periodo vigente (`defaultAcademicPeriod`, como en Incidencias), ordenadas por nivel, grado y sección. La columna «Sección» resuelve con todas las secciones y añade « · <periodo>» cuando la sección no es del vigente (o siempre, si no se pudo determinar); una desconocida muestra «Sección no disponible». Sin periodo vigente no se ofrece ninguna sección y se avisa.
- DECISION(#184): el diálogo del código no se cierra con Escape y no tiene X; solo «Listo». Un dispositivo activo sin latidos se muestra «Pendiente de activar». Si el código se perdió o nadie lo ingresó en el lector, hay que revocar el dispositivo y volver a emparejar: el backend no regenera códigos.
- DECISION(#184): `DialogoDispositivo` y `estilosDispositivos` replican el patrón de Auditoría porque el `Modal` compartido no atrapa el foco; extraerlo a un componente común es el pendiente «Foco del `Modal` compartido» de `docs/modulos/docente-inicio-asistencia.md`.
- Tras revocar, el foco pasa al botón «Actualizar».
- Métricas: el porcentaje y la latencia no se redondean de forma que contradiga el chip (1,96 % se ve con dos decimales; 1950 a 2050 ms se ven en ms; 999,6 ms es «1,0 s»). `getMetrics` valida curso, sesión y fecha antes de armar la URL.
- Decimales con coma («8,3 %», «1,2 s») armados a mano porque `es-PE` usa punto y el diseño pide coma.

## Pendientes
- [ ] TODO(#227): indicador del estado del lector y botón de contingencia directa en la asistencia del docente; depende de BACK #210 (endpoint de estado del lector para el docente). Usarán el mismo umbral de 90 s.
- [ ] Nota de backend (sin issue aún): exponer el nombre de quien emparejó; hoy solo llega `pairedBy`, un id.
