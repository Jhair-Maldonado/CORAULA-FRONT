# Módulo Administrador: credenciales y asistencia de cuentas

## Objetivo
Dar al ADMINISTRADOR las acciones de acceso del backend de BACK #163 (PR #183): desbloquear una cuenta, restablecer su
contraseña, reenviar las credenciales de un alumno a su apoderado principal y registrar al alumno con su apoderado principal
(alta individual e importación). Issues FRONT #151 y #182. Ninguna pantalla pide ni muestra una contraseña: la contraseña
temporal viaja solo por correo.

## Rutas
- `/administrador/personal` -> Personal de Secretaría: «Desbloquear» y «Restablecer contraseña» por cuenta habilitada.
- `/administrador/docentes/[id]` -> perfil del docente: los mismos botones sobre su cuenta de acceso (`account.userId`).
- `/administrador/alumnos/estudiante/[estudianteId]` -> «Reenviar credenciales al apoderado».
- `/administrador/alumnos` -> «Nuevo alumno» con la sección «Apoderado principal».
- Importación de matrícula (`ImportadorMatricula`) -> sin columna de correo del alumno; el apoderado principal exige correo.

## Componentes principales
- `AccountAssistanceDialog` (`feature/admin/vistas/(sistema)/personal/`): confirmación con motivo (1..1000, contador) para
  Desbloquear y Restablecer; advierte los efectos y que Desbloquear cierra sesiones aunque la cuenta no estuviera bloqueada.
- `ResendCredentialsDialog` (`.../(academico)/alumnos/components/`): confirmación sin motivo; nombra al apoderado principal activo
  del detalle y avisa que la contraseña anterior deja de funcionar. No muestra correo ni contraseña.
- `CreateStudentDialog`: sección «Apoderado principal» (siempre persona nueva) además de los datos del alumno.

## Estado/contexto
- `useAccountAssistance` (`src/hooks/useAccountAssistance.ts`): `busy`, `error` y `run(kind, target)` con un guard síncrono contra
  el doble envío. Devuelve el resultado (`ok` o `reload`) y la vista decide cerrar el diálogo y recargar.

## Servicios
- `accountAssistanceService.unlock(userId, reason)` -> `POST /v1/management/accounts/{userId}/unlock` (204 sin cuerpo).
- `accountAssistanceService.resetPassword(userId, reason)` -> `POST /v1/management/accounts/{userId}/password-reset` (202 sin cuerpo).
- `accountAssistanceService.resendStudentCredentials(studentId)` -> `POST /v1/management/students/{id}/credentials/resend`
  (sin cuerpo, 202 sin cuerpo).
- `studentsService.create` -> `POST /v1/management/students` ahora envía `primaryGuardian` por lista blanca
  (`dni, firstNames, paternalLastName, maternalLastName, phone, relationship, email`; nunca `personId` ni `authorizedPickup`).
- Tipos en `src/types/accountAssistanceApi.ts`; permisos `account.unlock`, `account.passwordReset` y `student.credentials.resend`
  (solo ADMINISTRADOR) en `src/config/permissions.ts`.

## Integración backend
- Los tres endpoints exigen `hasRole('ADMINISTRADOR')`. El motivo se recorta y se valida 1..1000 antes de enviar (el backend valida
  la longitud antes de recortar). El id debe ser un entero positivo.
- Los errores se deciden por `code` y nunca se muestra el `message` del backend: 400 `VALIDATION_ERROR`; 404 `ACCOUNT_NOT_FOUND` /
  `STUDENT_NOT_FOUND` (recarga los datos); 409 `ACCOUNT_DISABLED`, `STUDENT_ACCOUNT_NOT_AVAILABLE`, `PRIMARY_GUARDIAN_NOT_AVAILABLE`,
  `PRIMARY_GUARDIAN_EMAIL_REQUIRED`, `ACCOUNT_EMAIL_REQUIRED`; 503 `CREDENTIAL_DELIVERY_NOT_CONFIGURED`, `CREDENTIAL_KEY_UNAVAILABLE`,
  `CREDENTIAL_CIPHER_FAILED` (no cambió nada).
- Sin respuesta o 5xx sin código el resultado es incierto: se avisa que repetir invalida la contraseña enviada antes y no se reintenta.
- Alta individual: códigos nuevos `INVALID_INSTITUTIONAL_CODE` (400) y `ACCOUNT_EMAIL_ALREADY_EXISTS` (409, solo en la carrera de `usuario_email_key`), más los 409/503 anteriores.
  Un correo de apoderado que ya pertenece a una cuenta responde 409 SIN `code` (`AccountEmailConflictException`), igual que un DNI duplicado: el texto del 409 sin code cubre el DNI y el correo.
  `DNI_ALREADY_EXISTS` puede ser el DNI del apoderado (por ejemplo, el de un hermano): desde el alta no se puede vincular.
  El correo del alumno se deriva de su código (`codigo@coraula.edu.pe`) y las credenciales van al apoderado principal.
- Importación: `studentEmail` es opcional en el archivo y ya no se muestra; el apoderado principal exige correo
  (`guardianPrimary` / `MISSING_FIELD`). Confirmar llama al reenvío por fila, por lo que puede responder 409/503 `{error, code, message}`
  sin `preview`; `studentImportErrorMessage` decide por `code`; un 5xx sin code conocido muestra solo el texto genérico.
- 202 significa «encolado», no «recibido».

## Mocks temporales
- `src/mocks/http/fixtures/admin.ts`: `unlock`, `password-reset` y `credentials/resend` con 204/202 sin cuerpo, 404, 409 y 400.
  Alumnos 59 y 60 no tienen apoderados (409 `PRIMARY_GUARDIAN_NOT_AVAILABLE`); la cuenta 952 está deshabilitada (409 `ACCOUNT_DISABLED`);
  la cuenta 951 (sin persona) responde 409 `ACCOUNT_EMAIL_REQUIRED` al restablecer. `POST /students` exige `primaryGuardian` y lo agrega a `guardians`.
- Los 503 no tienen disparador en el mock; se cubren con pruebas unitarias.
- Preview y confirmación de la importación siguen en `MOCK_COVERAGE_EXCEPTIONS` (multipart).

## Decisiones técnicas
- `DECISION(#151)`: «Desbloquear» y «Restablecer contraseña» solo existen en Personal y en el perfil del docente porque exigen el
  `userId` de la cuenta; el detalle de alumno y apoderado no lo expone. El alumno usa «Reenviar credenciales».
- No hay indicador de bloqueo en el backend: «Desbloquear» siempre cierra sesiones y así se advierte en el diálogo.
- Los textos que decían «contraseña inicial = DNI» se reemplazaron: las cuentas reciben acceso con «Restablecer contraseña».
- La matriz de permisos se sincronizó con el backend @ 3352104; la auditoría quedó solo para ADMINISTRADOR (P2 de BACK #135) en `audit.read` y en el mock.

## Pendientes
- [ ] Mostrar «Desbloquear» a nivel de alumno/apoderado cuando el detalle exponga `userId` (backend) (issue por crear).
- [ ] Indicador de bloqueo de cuenta para ocultar «Desbloquear» cuando no aplique (backend) (issue por crear).
- [ ] El texto de errores 400/409 de la importación sin `code` aún usa el `message` del backend (comportamiento previo; un 5xx ya no) (issue por crear).

## Restablecer la contraseña del apoderado desde el perfil del alumno

- Cada tarjeta de apoderado activo con `accountUserId` y `accountEmail` (BACK PR #192; solo los rellena el `GET` del detalle del alumno) muestra «Restablecer contraseña» con `account.passwordReset` (solo ADMINISTRADOR).
- Reutiliza `AccountAssistanceDialog` (kind `reset`) y `POST /v1/management/accounts/{userId}/password-reset`, con motivo obligatorio. El aviso nombra el correo y nunca la contraseña.
- `toGuardianSummary` trata los campos ausentes o inválidos como `null` (backend anterior y respuesta del POST de vínculo).
