# Permisos en la interfaz

## Qué es y qué no es
`src/config/permissions.ts` es el catálogo central de lo que cada rol puede **hacer en la UI** (mostrar un botón, abrir una vista, habilitar una acción). Solo controla la interfaz: la autorización real es del backend (`SecurityConfiguration` y `@PreAuthorize`), que responde 403 aunque la UI deje intentar. Ocultar un botón no protege nada.

Fuente de los roles: `docs/permisos/matriz.yaml` del backend. El frontend guarda una copia en `tests/fixtures/permisos-matriz.yaml` (con el commit de origen en su primera línea) y `tests/permissions.test.tsx` comprueba que cada acción coincida con ella. El lector del fixture (`tests/helpers/permisosMatriz.ts`) entiende `publico`, `fuera_de_mvc` y `dispositivo: true` (endpoints de dispositivo, sin roles de usuario).

## Piezas
- `ACTION_ROLES`: acción → roles (`<entidad>.<verbo>`, por ejemplo `period.manage`).
- `ACTION_ENDPOINTS`: acción → endpoints del backend que la respaldan (puente con la matriz). La prueba exige que los roles de la acción sean la intersección de los de sus endpoints; con `{ prefijo }` (portal), la unión.
- `can(role, action)` y `canWithSession(auth, action)`: puras; falsas con rol nulo o desconocido y con acción inexistente. `canWithSession` exige además sesión `authenticated` y vigente.
- `rolesFor(action)`: lista de roles para `AuthGuard` (`allowedRoles`).
- `useCan(action)` (`src/hooks/useCan.ts`): hook para las vistas. Llámalo antes de cualquier `return` temprano.
- `FORBIDDEN_ACTION_MESSAGE` e `isForbidden(error)`: texto uniforme para el 403 de una escritura («No tienes permiso para esta acción.»). Los 403 de lectura conservan su mensaje propio.
- `src/utils/authRoutes.ts`: helpers de rol para login y guards (`isStaffRole`, `isPortalUserRole`, `portalPathForRole`); no deciden permisos de acciones.
- `incident.read` (FRONT #209): bandeja de incidencias de la Dirección (`GET /api/v1/management/incidents` y `/{id}`), solo ADMINISTRADOR; alimenta el ítem «Incidencias» del menú y la vista.
- `notifications.inbox` (FRONT #185): bandeja propia de notificaciones (`GET /api/v1/me/notifications` y `PATCH .../{id}/read`) para los cinco roles; `NotificationBell` solo se muestra y consulta si la sesión puede ejecutarla.
- Mensajería (FRONT #187): `conversation.read` (`GET /api/v1/me/conversations`, `/{id}` y `/{id}/messages`), `conversation.send` (`POST .../{id}/messages`) y `message.report` (`POST .../{id}/messages/{messageId}/reports`) para docente, apoderado y alumno; `conversation.start` (`POST /api/v1/me/conversations`) solo docente y apoderado, y `conversation.teachers` (`GET /api/v1/guardian/students/{studentId}/teachers`) solo apoderado. Se separó `conversation.teachers` porque el formato asocia una lista de roles a cada acción y la matriz difiere por endpoint. Ver `docs/modulos/mensajeria.md`.
- Moderación de mensajería (FRONT #188, solo ADMINISTRADOR): `messagingModeration.read` (`GET /api/v1/management/messaging/reports` y `/alerts`), `messagingModeration.resolve` (`POST .../reports/{id}/resolve` y `.../alerts/{id}/resolve`), `messagingTerm.manage` (`GET`, `POST` y `DELETE .../terms`) y `conversation.supervise` (`POST .../conversations/{id}/supervise`). La vista pide `messagingModeration.read` antes de cualquier petición; los botones de resolver, el alta y baja de términos y la lectura supervisada se condicionan por su acción. La matriz del backend ya las incluye (`tests/fixtures/permisos-matriz.yaml`). Ver `docs/modulos/admin-mensajeria.md`.
- Dispositivos de asistencia (FRONT #184): `attendanceDevice.manage` (`GET` y `POST /api/v1/management/attendance-devices` y `POST .../{id}/revoke`), solo ADMINISTRADOR; alimenta el ítem «Dispositivos de asistencia» del menú y la vista. `attendanceMetrics.read` (`GET /api/v1/teacher/section-courses/{id}/attendance/metrics`), solo DOCENTE; condiciona la tarjeta de lecturas del lector en la asistencia. La ruta de gestión de métricas (`/api/v1/management/section-courses/{id}/attendance/metrics`) no tiene vista y queda sin acción. Ver `docs/modulos/admin-dispositivos-asistencia.md`.

## Cómo añadir una acción
1. Verifica el endpoint y sus roles en la matriz del backend (`docs/permisos/matriz.yaml`).
2. Agrega la acción a `ACTION_ROLES` y sus endpoints a `ACTION_ENDPOINTS`.
3. Usa `useCan('<acción>')` en la vista; nunca compares el rol a mano.
4. Si la ruta se simula en `src/mocks/http/fixtures/`, usa los mismos roles que la matriz: `tests/permissions.test.tsx` lo comprueba.
5. En escrituras, muestra `FORBIDDEN_ACTION_MESSAGE` ante un 403.

## Regla de actualización del fixture
Cuando cambie `docs/permisos/matriz.yaml` en el backend, se abre un issue en el frontend: se copia el archivo al fixture (actualizando el commit del comentario inicial), se ajusta el catálogo y las pruebas fallan hasta que coincidan.

## Pendientes
- Resuelto: la matriz del backend (@ 3352104) ya restringe la auditoría a ADMINISTRADOR; `audit.read` y las rutas simuladas de auditoría se alinearon.
- Fixture actualizado a la matriz completa de `develop` @ 94ff884 (FRONT #187): añade `GET /api/v1/guardian/students/{studentId}/teachers` (BACK #194) respecto de @ 1540646; las acciones existentes no cambiaron.
- Lector simulado (FRONT #183 y #230): `POST /api/v1/devices/heartbeat`, `POST /api/v1/devices/attendance/session` y `POST /api/v1/devices/attendance/captures` son de dispositivo (`dispositivo: true`, sin roles de usuario): se autentican con `X-Device-Token`, no con el JWT. La entrada de sesión se añade al fixture local según el contrato BACK #213 proporcionado. No hay acción nueva en `permissions.ts` ni se usa `useCan`: la pantalla `/dispositivo` es pública, queda fuera de `PasswordChangeGate` y `UsagePolicyGate`, y sus rutas simuladas no declaran `roles`. `tests/deviceReader.test.tsx` comprueba las tres rutas. Ver `docs/modulos/dispositivo-lector-simulado.md`.
- Fixture anterior, de `develop` @ 1540646 (FRONT #209): añade los endpoints de dispositivo (`/api/v1/devices/...`, sin roles) y las incidencias de gestión. Las acciones existentes no cambiaron.
