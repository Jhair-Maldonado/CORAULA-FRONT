# Dispositivo: lector de asistencia simulado (FRONT #183, BIO-SIM-PANTALLA)

## Objetivo
Pantalla del celular que actúa como lector biométrico **simulado** de un aula: se activa con el código que la Dirección obtiene al emparejar el dispositivo (FRONT #184), envía latidos y registra lecturas por código de alumno. No lee ninguna huella (excepción aprobada de R9 por RFC-025, D11).

## Rutas
- `/dispositivo`: pública, fuera de los portales. Sin sesión de usuario; nunca usa el JWT. `robots: noindex`. Cabeceras propias en `next.config.mjs` (D7).

## Componentes principales (`feature/dispositivo/vistas/`)
- `vistaDispositivo.tsx`: elige entre activar, lector y revocado según la credencial.
- `vistaActivarDispositivo.tsx`: campo del código (tipo contraseña, con «Mostrar»), «Pegar» y «Activar».
- `vistaLectorDispositivo.tsx`: nombre del dispositivo, «Código del alumno», sensor dibujado (`sensorHuella.tsx`, región `aria-live`), aviso «Simulación: no se lee ninguna huella», selector de tasa (solo MOCK y LOCAL) y «Olvidar este dispositivo» con confirmación.
- `vistaDispositivoRevocado.tsx`: 401 del backend.

## Capas
`vista → hook → adapter → service (deviceHttpClient) → types/deviceAttendanceApi.ts`
- Hooks: `useDeviceToken`, `useDeviceActivation`, `useDeviceHeartbeat`, `useDeviceCapture`, `useDeviceWakeLock`.
- Adapter: `src/adapters/deviceAttendanceAdapter.ts`.
- Servicio: `src/services/device/deviceAttendanceService.ts`, `deviceHttpClient.ts` (instancia Axios propia), `deviceTokenStore.ts`.
- Configuración: `src/config/deviceConfig.ts`.

## R3: origen de cada dato
| Elemento de UI | Campo del backend | Endpoint |
|---|---|---|
| Nombre del dispositivo | `AttendanceDeviceView.name` | `POST /api/v1/devices/heartbeat` |
| Estado «Listo» / «Sin conexión» | éxito o fallo del latido (el cliente no usa `online`) | `POST /api/v1/devices/heartbeat` |
| Curso y horario de Lima; «No hay clase abierta» | `open`, `scheduleId`, `courseName`, `startsAt`, `endsAt` | `POST /api/v1/devices/attendance/session` |
| «Registrado · 08:05» | `status` (`PRESENTE`) y `recordedAt` en America/Lima | `POST /api/v1/devices/attendance/captures` |
| «Registrado con tardanza · 08:05» | `status` (`TARDANZA`) y `recordedAt` | `POST /api/v1/devices/attendance/captures` |
| «No reconocido, intente de nuevo» | `result = FAILURE` | `POST /api/v1/devices/attendance/captures` |
| «Ya estaba registrado» | 409 `ATTENDANCE_ALREADY_RECORDED` | captura |
| «No hay clase abierta» | 409 `ATTENDANCE_SESSION_CLOSED` | captura |
| «Código no reconocido en esta aula» | 403 (sin `code`) | captura |
| «Este lector fue revocado» | 401 | latido o captura |
| Nombre del alumno | no se muestra (D6, privacidad de menores) | n/a |

## Contrato (develop 63fb0c7)
- Canal `/api/v1/devices/**` (autoridad `DEVICE`, sin CSRF, sin estado). El JWT de usuario se ignora.
- Credencial en `X-Device-Token`, formato `^[A-Za-z0-9_-]{43}$`; no caduca ni rota. Dos cabeceras o credencial revocada: 401.
- CORS: solo `POST`/`OPTIONS` con `X-Device-Token`, `Content-Type`, `Accept`. No se envía `Authorization` ni `Idempotency-Key`; `withCredentials: false`.
- Latido sin cuerpo cada 30 s (en línea si el último tiene <= 90 s).
- Sesión sin cuerpo mediante `deviceHttpClient`: `{open:false}` o `{open:true,scheduleId,courseName,startsAt,endsAt}`. Consulta inicial y manual, sin sondeo ni reintentos automáticos. Registrar queda bloqueado si no hay clase o falla la consulta. Un 401 reutiliza la revocación; un 429 bloquea nuevas consultas hasta `Retry-After` (segundos o fecha HTTP; 60 s si falta o es inválido). Al finalizar la espera no se envía ninguna petición.
- Justo antes de enviar la captura, tras la lectura simulada, se revalida la sesión. Si cambia `scheduleId`, se actualizan curso y horario, se conserva el código y se pide pulsar Registrar de nuevo. Si cierra o la captura devuelve 409 `ATTENDANCE_SESSION_CLOSED`, se muestra «No hay clase abierta», sin reenviar la captura. Un candado síncrono cubre lectura, revalidación y envío frente al doble toque.
- Captura `{scheduleId > 0, studentCode 1..50, result SUCCESS|FAILURE, latencyMs >= 0}` con lista blanca en el servicio.
- El fixture local de permisos incorpora sesión, latido y captura con `dispositivo: true`, sin roles de usuario (ver `docs/permisos.md`). La entrada de sesión sigue el contrato BACK #213 proporcionado.

## Decisiones
- **D1** Credencial en `localStorage` con la clave `coraula.device`; se borra con 401 y con «Olvidar este dispositivo»; nunca en URL, consola, mensajes ni eventos. El cierre de sesión de usuario no la toca y olvidar el dispositivo no toca la sesión de usuario.
- **D2** Ruta pública fuera de los portales; excluida de `PasswordChangeGate` y `UsagePolicyGate` con `DEVICE_ROUTE`/`isDeviceRoute` (`src/utils/authRoutes.ts`). `AuthGuard` y `GuestGuard` no se usan en esta ruta.
- **D3** El código se pega o escribe (campo de texto enmascarado con CSS `-webkit-text-security`, no `type="password"`, para que Chrome y Android no ofrezcan guardarlo en el gestor de contraseñas; sin `name` ni campo de usuario; en navegadores sin esa propiedad el texto se ve hasta que se desactive el modo «oculto»), se valida por formato y se activa con un latido de prueba **antes** de guardarlo (`tryCandidate` → `commitCandidate`).
- **D3 (aviso)** Tras activar se muestra «Borra el código del portapapeles si lo copiaste». No se lee ni se escribe el portapapeles.
- **D4** Identificación solo por código escrito (sin QR; por eso `Permissions-Policy: camera=()`).
- **D5** Tasa de rechazo simulada por defecto 1 % (no choca con el KPI < 2 %). El selector solo existe en MOCK y LOCAL; en PRODUCCIÓN `effectiveRejectionRate` ignora cualquier valor. Sin PIN: en el cliente no se protege.
- **D6** Tras capturar solo se muestra «Registrado · 08:05», sin nombre del alumno.
- **D7** `headers()` en `next.config.mjs` solo para `/dispositivo`: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=()`. Coordinado con FRONT #219 (cabeceras globales): no debe sobrescribirlas para esta ruta.
- **D8** Latido a 30 s con pausa si la pestaña está oculta (se cancela el latido en curso), latido inmediato al volver visible y con el evento `online`, retroceso 30 s y luego 60 s (tope), banner «Sin conexión» y Wake Lock opcional sin error si el navegador no lo soporta.
- **D9** Sin sesión de usuario: `deviceHttpClient` no lleva los interceptores de usuario (no `Authorization`, no `auth:unauthorized`, no eventos de contraseña ni de política).
- **D10 (FRONT #230 / BACK #213)** El horario solo procede de la consulta autenticada de sesión. Se eliminan las props de horario y la restricción provisional a MOCK; ningún horario ficticio se resuelve en el flujo real. El fixture mantiene `DEVICE_MOCK_SCHEDULE_ID` y `MOCK_DEVICE_OPEN_SESSION`, con curso Matemática de 08:00 a 09:30 en Lima. Las pruebas pueden cambiar la sesión del almacén con `setMockDeviceSession`.
- **D11** La biometría simulada es la excepción aprobada de R9 (RFC-025); la pantalla siempre avisa «Simulación: no se lee ninguna huella».

## MOCK
`src/mocks/http/fixtures/dispositivo.ts` (rutas sin roles, validan `x-device-token`). El código del dispositivo es derivado del id (`mockDeviceToken`: `MOCK-TOKEN-NO-REAL-` + id con ceros, 43 caracteres): dispositivo 1 y 2 activos, 3 revocado; el que emite el emparejamiento de #184 sirve para activar el lector. Códigos de alumno ficticios con `scheduleId` 9001:
| Código | Respuesta |
|---|---|
| `C26000057` | 200 `PRESENTE` (un segundo registro responde 409 duplicado) |
| `C26000059` | 200 `TARDANZA` |
| `C26000902` | 409 `ATTENDANCE_ALREADY_RECORDED` |
| `C26000901` | 409 `ATTENDANCE_SESSION_CLOSED` |
| `C26000900` u otro | 403 (código ajeno) |
Con `result = FAILURE` responde 200 con `attendanceId` y `status` nulos. Sin credencial, desconocida, revocada o con dos cabeceras: 401 sin `code`.

## Riesgos
Residuales del backend (a gestionar en el repositorio del backend):
- **R1 (alto)**: `result` lo decide el cliente. La tasa de rechazo es una simulación y el backend no puede verificarla.
- **R2 (alto)**: el token portador no caduca ni rota y no hay alerta de uso anómalo. Quien lo copia puede latir y capturar hasta que la Dirección revoque el dispositivo (#184).
- **R4 (medio)**: enumeración de códigos de alumno y de horarios por la diferencia entre 403 y 200/409.

Del frontend:
- **Sesión de usuario en el mismo origen**: el celular lector no debe tener una sesión de usuario abierta (comparte origen y `localStorage` con los portales). A futuro, un subdominio propio para el lector aislaría el almacenamiento.
- **XSS en el mismo origen** podría leer `localStorage`; se depende de la ausencia de HTML inyectado y de las cabeceras.
- **Carrera entre pestañas (B1)**: un 401 solo borra la credencial si es la que llevó la petición (`clearIfMatches`); si otra pestaña guardó una nueva, se reintenta con ella.
- **Temporizadores en pestaña oculta**: los navegadores los limitan; por eso se pausa el latido y se envía uno al volver visible. Un dispositivo con la pantalla apagada aparece «Sin señal».
- **Privacidad de menores**: no se muestra el nombre del alumno ni se registra el código en consola.

## Verificación de cabeceras (D7)
`next.config.mjs` fija `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` y `Permissions-Policy: camera=()` para `/dispositivo/:path*`. Verificar en un preview de Vercel que se aplican a `/dispositivo` y a `/dispositivo/x` (incluido `no-store`):
```bash
curl -I https://<preview>.vercel.app/dispositivo
curl -I https://<preview>.vercel.app/dispositivo/x
```
Para FRONT #219: si añade una regla global de cabeceras, no debe sobrescribir las de `/dispositivo` (la última regla que coincide gana) y debe considerar `frame-ancestors 'none'` en la CSP.

## Verificación de FRONT #230
`tests/deviceReader.test.tsx` cubre consulta sin cuerpo y credencial aislada, clase abierta/cerrada, reconsulta manual, 401 y 429 en consulta inicial/revalidación/captura, `Retry-After`, cambio de horario, doble toque y cierre entre consulta y captura. Se mantienen las pruebas de emparejamiento, activación y latidos. La verificación con fixtures no acredita integración con el backend real.
