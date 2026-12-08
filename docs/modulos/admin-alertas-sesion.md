# Módulo Administrador: alertas de seguridad y cierre de sesión

## Objetivo
Cubrir en el frontend el RFC-027 (FRONT #186): el cierre de sesión revoca el token en el backend, el usuario cuya sesión fue
revocada recibe un aviso claro y el ADMINISTRADOR consulta y revisa las alertas de seguridad dentro de Auditoría.

## Rutas
- `/administrador/auditoria` -> pestañas «Eventos» (vista existente) y «Alertas de seguridad» (nueva). Solo ADMINISTRADOR (`audit.read`):
  un DIRECTIVO que entra por URL directa ve «Acceso no autorizado» y no se hace ninguna petición.
- `/login` y `/login/security/administrador` -> muestran el aviso de sesión cerrada una sola vez.

## Componentes principales
- `vistaAuditoria.tsx`: protege toda la vista con `useCan('audit.read')` y contiene las pestañas (`tablist`/`tab`/`tabpanel`, flechas, Inicio y Fin).
- `AlertasSeguridad.tsx`: filtros (estado, tipo, ID de usuario, desde y hasta), tabla Fecha / Usuario / Tipo / Evidencia / Estado / Acción, paginación y
  los estados de carga, error con «Reintentar», vacío y 403. «Revisar» solo aparece en alertas abiertas y con `securityAlert.review`.
  Las alertas revisadas muestran «Revisada por Usuario #id», la fecha y el motivo como texto (nunca HTML).
- `ReviewAlertDialog.tsx`: resultado («Marcar como revisada» o «Descartar»), «Motivo» obligatorio con contador x/1000 y `maxLength`, aviso de irreversibilidad,
  guard síncrono contra el doble envío.
- `estilosAuditoria.tsx`: clases y `ErrorNotice` compartidos por las pestañas.

## Estado/contexto
- `useSecurityAlerts(canRead, canReview)` (`src/hooks/useSecurityAlerts.ts`): consulta con `AbortController`, filtros, paginación y revisión; recarga tras revisar
  y ante 404 o 409. Sin permiso no llama al servicio.
- `useAuthNotice` (`src/hooks/useAuthNotice.ts`): consume una sola vez el aviso de sesión pendiente (tolera Strict Mode).
- `AuthContext`: `logout()` revoca antes de borrar; `handleUnauthorized` distingue `SESSION_REVOKED`.

## Servicios
- `securityAlertsService.list(params, signal)` -> `GET /v1/management/security-alerts` (solo ADMINISTRADOR). Envía solo `page`, `size`, `state`, `type`, `userId`, `from`, `to`.
- `securityAlertsService.review(id, body)` -> `POST /v1/management/security-alerts/{id}/review` (es POST, no PATCH). Valida sin red id entero positivo, estado y motivo (1 a 1000
  caracteres tras recortar).
- `authService.logout(signal?)` -> `POST /v1/auth/logout` (204, timeout 5 s).
- Mensajes por estado y código en `securityAlertErrorMessage`; nunca se muestra el `message` del backend.

## Integración backend
- Respuesta de alertas: `PagedResponse` ordenada por fecha descendente con `{id, type, userId, evidence, createdAt, state, reviewedBy, reviewReason, reviewedAt}`.
  No trae nombres de usuario ni severidad, por eso se muestra «Usuario #id».
- Evidencia: `{rule}` (alertas de sesión; el adapter muestra la descripción en español) o `{count, threshold, windowMinutes}` («21 cambios en 10 min (umbral 20)»).
- Revisión irreversible. Errores `{error, message, code}`: 400 `VALIDATION_ERROR`, 404 `SECURITY_ALERT_NOT_FOUND`, 409 `SECURITY_ALERT_ALREADY_REVIEWED`, 403 `ACCESS_DENIED`.
- 401 `SESSION_REVOKED` -> aviso + redirección; 401 sin `code` -> cierre local sin aviso; 503 `AUTHENTICATION_UNAVAILABLE` no cierra la sesión.
- Textos del aviso: personal «Tu sesión se cerró porque iniciaste sesión en otro dispositivo.»; apoderado y estudiante «Tu sesión se cerró. Vuelve a iniciar sesión.».
- Matriz de permisos: acciones `securityAlert.read` y `securityAlert.review` (solo ADMINISTRADOR); `logout` para los cinco roles.

## Mocks temporales
Todo en `src/mocks/http`: `POST /v1/auth/logout` (204, cinco roles) en `mockAuth.ts`; seis alertas ficticias en `fixtures/shared.ts` (`seedSecurityAlerts`) y las rutas
`GET /security-alerts` (filtros, paginación, `from < to`) y `POST /security-alerts/:id/review` (400 antes que 404, 404, 409) en `fixtures/admin.ts`.

## Decisiones técnicas
- DECISION(#186): el rol se lee antes de invalidar la sesión; con varios 401 simultáneos solo el primero tiene rol, así que el aviso y la redirección no se duplican.
- DECISION(#186): el aviso guarda solo un tipo de lista blanca (`SESSION_REVOKED_STAFF` o `SESSION_REVOKED`) en `sessionStorage`; el texto vive en el front.
- DECISION(#186): `AuthGuard` envía al login institucional las rutas `/administrador*` y `/docente*`; `/cambiar-contrasena` hace lo mismo con el último rol conocido.
- DECISION(#186): `logout()` conserva la firma `() => void` para no cambiar los dobles de prueba existentes.
- DECISION(#186): el refactor R2 (hook y adapter) de «Eventos» se aplaza a un issue de seguimiento; solo la parte nueva (alertas) cumple R2 completo.
- DECISION(#186): el backend no expone nombres en `SecurityAlertResponse`; se sigue el patrón de Auditoría («Usuario #id»).
- SECURITY: `logout()` copia el token y limpia token y rol en el clic, antes de cualquier espera; la revocación usa la copia en una cabecera Authorization explícita (con `fetch` y `keepalive` en modo real) y `AuthContext.loggingOut` evita segundas navegaciones y deshabilita los botones de cerrar sesión.
- La política de uso quedó fuera de este PR; la implementa FRONT #200 (ver `politica-uso.md`).

## Pendientes
- [ ] Verificar en staging que el `POST /v1/auth/logout` con `keepalive` llega y devuelve 204: con un preflight CORS algunos navegadores pueden no enviarlo; entonces solo queda el cierre local y el JWT vive hasta `exp`.
- [x] Issue de backend y de frontend de la política de uso: el backend ya la soporta y el frontend la implementa en FRONT #200.
- [ ] Issue de seguimiento (lo creará el usuario, sin número aún) para el refactor R2 de la pestaña «Eventos» de Auditoría: hoy llama a `auditService` desde la vista, según `DECISION(#186)` en `vistaAuditoria.tsx`.
- [ ] Issue de backend (sin número aún) para exponer el nombre de la persona en `SecurityAlertResponse`; mientras tanto se muestra «Usuario #id» (`DECISION(#186)` en `securityAlertsAdapter.ts`).
