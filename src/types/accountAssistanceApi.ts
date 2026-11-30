// BACK #163 (PR #183): asistencia de cuentas y credenciales. Solo ADMINISTRADOR.
//   POST /v1/management/accounts/{userId}/unlock          body {reason}  -> 204 sin cuerpo
//   POST /v1/management/accounts/{userId}/password-reset  body {reason}  -> 202 sin cuerpo
//   POST /v1/management/students/{id}/credentials/resend  sin cuerpo     -> 202 sin cuerpo
// Las respuestas de éxito no traen cuerpo ni contraseña: la contraseña temporal viaja solo por correo.

export interface AccountAssistanceReasonRequest {
  /** Obligatorio, no vacío tras recortar y de hasta 1000 caracteres. */
  reason: string;
}

/** Operación de asistencia; decide el texto de éxito y de error. */
export type AccountAssistanceKind = 'unlock' | 'reset' | 'resend';

/** Códigos `code` del backend para estas operaciones (los 400 de @Valid llegan sin code). */
export type AccountAssistanceErrorCode =
  | 'VALIDATION_ERROR'
  | 'ACCOUNT_NOT_FOUND'
  | 'STUDENT_NOT_FOUND'
  | 'ACCOUNT_DISABLED'
  | 'STUDENT_ACCOUNT_NOT_AVAILABLE'
  | 'PRIMARY_GUARDIAN_NOT_AVAILABLE'
  | 'PRIMARY_GUARDIAN_EMAIL_REQUIRED'
  | 'ACCOUNT_EMAIL_REQUIRED'
  | 'CREDENTIAL_DELIVERY_NOT_CONFIGURED'
  | 'CREDENTIAL_KEY_UNAVAILABLE'
  | 'CREDENTIAL_CIPHER_FAILED';
