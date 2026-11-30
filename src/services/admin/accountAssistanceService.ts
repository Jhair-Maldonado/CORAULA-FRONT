import { isAxiosError } from 'axios';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import type { AccountAssistanceErrorCode, AccountAssistanceKind, AccountAssistanceReasonRequest } from '@/types/accountAssistanceApi';

// BACK #163 (PR #183). Todo el detalle del cable vive aquí: un ajuste del contrato solo toca este archivo.
const accounts = '/v1/management/accounts';
const students = '/v1/management/students';

/** Longitud máxima del motivo (`@Size(max = 1000)` en el backend, que valida antes de recortar). */
export const maxAssistanceReasonLength = 1000;

const reasonRequired = 'Indica el motivo (obligatorio, hasta 1000 caracteres).';
const invalidRequest = 'No se pudo validar la solicitud. Actualiza la página e intenta nuevamente.';

/** Texto de error del motivo antes de enviar; `null` si es válido (1..1000 caracteres tras recortar). */
export function assistanceReasonValidation(reason: string): string | null {
  const text = reason.trim();
  if (!text) return reasonRequired;
  if (text.length > maxAssistanceReasonLength) return 'El motivo no puede superar los 1000 caracteres.';
  return null;
}

function checkedId(id: number, what: string): number {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`No se pudo identificar ${what}.`);
  return id;
}

function checkedReason(reason: string): AccountAssistanceReasonRequest {
  if (assistanceReasonValidation(reason)) throw new Error(reasonRequired);
  // Lista blanca: solo `reason`, ya recortado.
  return { reason: reason.trim() };
}

function expectStatus(status: number, expected: number, what: string): void {
  if (status !== expected) throw new Error(`La respuesta de ${what} no coincide con lo esperado.`);
}

/**
 * Asistencia de cuentas (solo ADMINISTRADOR; ver `account.unlock`, `account.passwordReset` y
 * `student.credentials.resend` en `src/config/permissions.ts`). Ninguna operación devuelve ni recibe contraseñas.
 */
export const accountAssistanceService = {
  /**
   * Desbloquea la cuenta y revoca todas sus sesiones. Espera 204 sin cuerpo.
   * @param userId id de usuario (entero positivo).
   * @param reason motivo; se recorta y se valida 1..1000 antes de llamar a la red.
   */
  async unlock(userId: number, reason: string): Promise<void> {
    const id = checkedId(userId, 'la cuenta');
    const body = checkedReason(reason);
    const response = await httpClient.post(`${accounts}/${id}/unlock`, body);
    expectStatus(response.status, 204, 'el desbloqueo');
  },

  /**
   * Programa el envío de una contraseña temporal al correo de la cuenta y revoca sus sesiones. Espera 202 sin cuerpo
   * (encolado, no recibido). La contraseña anterior deja de funcionar y se fuerza el cambio al ingresar.
   */
  async resetPassword(userId: number, reason: string): Promise<void> {
    const id = checkedId(userId, 'la cuenta');
    const body = checkedReason(reason);
    const response = await httpClient.post(`${accounts}/${id}/password-reset`, body);
    expectStatus(response.status, 202, 'el restablecimiento');
  },

  /**
   * Programa nuevas credenciales para el apoderado principal del alumno. SIN cuerpo; espera 202 sin cuerpo.
   * La contraseña anterior deja de funcionar.
   */
  async resendStudentCredentials(studentId: number): Promise<void> {
    const id = checkedId(studentId, 'al alumno');
    const response = await httpClient.post(`${students}/${id}/credentials/resend`);
    expectStatus(response.status, 202, 'el reenvío de credenciales');
  },
};

// Código -> únicos estados HTTP con los que puede viajar (BACK #163). Un código con otro estado se ignora.
const contractStatuses = {
  VALIDATION_ERROR: [400],
  ACCOUNT_NOT_FOUND: [404],
  STUDENT_NOT_FOUND: [404],
  ACCOUNT_DISABLED: [409],
  STUDENT_ACCOUNT_NOT_AVAILABLE: [409],
  PRIMARY_GUARDIAN_NOT_AVAILABLE: [409],
  PRIMARY_GUARDIAN_EMAIL_REQUIRED: [409],
  ACCOUNT_EMAIL_REQUIRED: [409],
  CREDENTIAL_DELIVERY_NOT_CONFIGURED: [503],
  CREDENTIAL_KEY_UNAVAILABLE: [503],
  CREDENTIAL_CIPHER_FAILED: [503],
} as const satisfies Record<AccountAssistanceErrorCode, readonly number[]>;

const deliveryUnavailable = 'El envío de credenciales por correo no está disponible. No se cambió ninguna contraseña. Contacta al equipo técnico.';
const notFound = 'La cuenta o el alumno ya no existe. Se actualizaron los datos.';

const codeMessages: Record<AccountAssistanceErrorCode, string> = {
  VALIDATION_ERROR: reasonRequired,
  ACCOUNT_NOT_FOUND: notFound,
  STUDENT_NOT_FOUND: notFound,
  ACCOUNT_DISABLED: 'La cuenta está deshabilitada. Habilítala antes de continuar.',
  STUDENT_ACCOUNT_NOT_AVAILABLE: 'El alumno no está activo o no tiene cuenta de acceso.',
  PRIMARY_GUARDIAN_NOT_AVAILABLE: 'El alumno no tiene un apoderado principal activo. Regístralo o actívalo y vuelve a intentarlo.',
  PRIMARY_GUARDIAN_EMAIL_REQUIRED: 'El apoderado principal no tiene una cuenta habilitada con un correo válido. Corrige su correo antes de enviar las credenciales.',
  ACCOUNT_EMAIL_REQUIRED: 'La cuenta no tiene un correo válido para recibir la contraseña temporal.',
  CREDENTIAL_DELIVERY_NOT_CONFIGURED: deliveryUnavailable,
  CREDENTIAL_KEY_UNAVAILABLE: deliveryUnavailable,
  CREDENTIAL_CIPHER_FAILED: deliveryUnavailable,
};

/** Código de contrato reconocido de la respuesta (con su estado HTTP válido), o `null`. */
export function accountAssistanceErrorCode(error: unknown): AccountAssistanceErrorCode | null {
  return contractErrorCode<AccountAssistanceErrorCode>(error, contractStatuses);
}
const errorCode = accountAssistanceErrorCode;

/**
 * Sin respuesta, o 5xx sin un código de contrato: el efecto puede haberse aplicado o no. Nunca reintentar solo.
 * Los 503 con código conocido son seguros (no cambió nada).
 */
export function isUncertainAccountAssistance(error: unknown): boolean {
  if (!isAxiosError(error)) return true;
  const status = error.response?.status;
  if (status === undefined) return true;
  return status >= 500 && errorCode(error) === null;
}

/** 404 y cuenta deshabilitada: lo que se ve en pantalla quedó desactualizado y hay que recargar los datos. */
export function accountAssistanceReloads(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'ACCOUNT_NOT_FOUND' || code === 'STUDENT_NOT_FOUND' || code === 'ACCOUNT_DISABLED'
    || (isAxiosError(error) && error.response?.status === 404);
}

/** Texto de error en español; decide por `code` y nunca muestra el `message` del backend. */
export function accountAssistanceErrorMessage(error: unknown, kind: AccountAssistanceKind): string {
  if (isUncertainAccountAssistance(error)) {
    return kind === 'unlock'
      ? 'No se pudo confirmar el desbloqueo. Si lo repites, se cerrarán de nuevo las sesiones abiertas de la cuenta.'
      : 'No se pudo confirmar el envío. Si lo repites, la contraseña enviada antes dejará de funcionar.';
  }
  const code = errorCode(error);
  if (code === 'VALIDATION_ERROR' && kind === 'resend') return invalidRequest;
  if (code) return codeMessages[code];
  switch (isAxiosError(error) ? error.response?.status : undefined) {
    case 400: return kind === 'resend' ? invalidRequest : reasonRequired;
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return FORBIDDEN_ACTION_MESSAGE;
    case 404: return notFound;
    default: return 'No se pudo completar la acción. Intenta nuevamente.';
  }
}

/** Texto de un código de contrato (sin el `message` del backend). */
export function accountAssistanceCodeMessage(code: AccountAssistanceErrorCode): string {
  return codeMessages[code];
}

/** Texto de éxito. `email` es el correo de la cuenta (solo para el restablecimiento). */
export function accountAssistanceSuccessMessage(kind: AccountAssistanceKind, email?: string): string {
  switch (kind) {
    case 'unlock': return 'Cuenta desbloqueada. Se cerraron sus sesiones abiertas.';
    case 'reset': return `Se programó el envío de una contraseña temporal a ${email ?? 'el correo de la cuenta'}. Deberá cambiarla al ingresar.`;
    case 'resend': return 'Se programó el envío de nuevas credenciales del alumno a su apoderado principal. Las anteriores dejaron de funcionar.';
  }
}
