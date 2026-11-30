// Códigos de error del portal del estudiante (StudentPortalController, B#140), resueltos con contractErrorCode:
// un code cuenta solo si llega con uno de sus estados del contrato. 401 y 403 nunca llevan code.
// Los mensajes son propios: nunca se muestra el texto del servidor.
import { isAxiosError } from 'axios';
import { contractErrorCode } from '@/services/admin/contractErrors';
import { GuardianContractError } from '@/lib/guardianContract';

export const STUDENT_PORTAL_CONTRACT_STATUSES = {
  VALIDATION_ERROR: [400],
  DATE_RANGE_INVALID: [400],
  DATE_RANGE_TOO_LONG: [400],
  STUDENT_NOT_FOUND: [404],
  STUDENT_NOT_ENROLLED: [404],
  REPORT_NOT_FOUND: [404],
  REPORT_NOT_PUBLISHED: [409],
} as const satisfies Record<string, readonly number[]>;
export type StudentPortalErrorCode = keyof typeof STUDENT_PORTAL_CONTRACT_STATUSES;

export function studentPortalErrorCode(error: unknown): StudentPortalErrorCode | null {
  return contractErrorCode(error, STUDENT_PORTAL_CONTRACT_STATUSES);
}

export const STUDENT_SESSION_EXPIRED = 'La sesión ha expirado. Vuelve a iniciar sesión.';
export const STUDENT_NO_ACCESS = 'Tu cuenta no tiene acceso al portal del estudiante.';
export const STUDENT_NO_CONNECTION = 'No se pudo conectar con el servidor. Intenta nuevamente.';
export const STUDENT_NOT_ENROLLED_MESSAGE = 'No tienes una matrícula activa.';
export const STUDENT_NOT_FOUND_MESSAGE = 'Tu perfil de estudiante no está disponible.';

export type StudentReadSubject = 'schedule' | 'attendance' | 'published' | 'report' | 'reportPdf' | 'sectionCourses';
const generic: Record<StudentReadSubject, string> = {
  schedule: 'No se pudo cargar tu horario. Intenta nuevamente.',
  attendance: 'No se pudo cargar tu asistencia. Intenta nuevamente.',
  published: 'No se pudieron cargar tus libretas publicadas. Intenta nuevamente.',
  report: 'No se pudo cargar tu libreta. Intenta nuevamente.',
  reportPdf: 'No se pudo descargar tu libreta. Intenta nuevamente.',
  sectionCourses: 'No se pudieron cargar tus cursos. Intenta nuevamente.',
};
const codeMessages: Record<StudentPortalErrorCode, string> = {
  VALIDATION_ERROR: 'La consulta no es válida.',
  DATE_RANGE_INVALID: 'El rango de fechas no es válido.',
  DATE_RANGE_TOO_LONG: 'El rango no puede superar 92 días.',
  STUDENT_NOT_FOUND: STUDENT_NOT_FOUND_MESSAGE,
  STUDENT_NOT_ENROLLED: STUDENT_NOT_ENROLLED_MESSAGE,
  REPORT_NOT_FOUND: 'Tu libreta no está disponible.',
  REPORT_NOT_PUBLISHED: 'Tu libreta todavía no está publicada.',
};

/** Mensaje propio para un fallo de lectura del portal; nunca repite el texto que envía el servidor. */
export function studentReadErrorMessage(error: unknown, subject: StudentReadSubject): string {
  if (error instanceof GuardianContractError || !isAxiosError(error)) return generic[subject];
  const status = error.response?.status;
  if (status === undefined) return STUDENT_NO_CONNECTION;
  if (status === 401) return STUDENT_SESSION_EXPIRED;
  if (status === 403) return STUDENT_NO_ACCESS;
  const code = studentPortalErrorCode(error);
  if (code) return codeMessages[code];
  if (status === 404) return subject === 'report' || subject === 'reportPdf' ? codeMessages.REPORT_NOT_FOUND : STUDENT_NOT_FOUND_MESSAGE;
  if (status === 400) return subject === 'attendance' ? codeMessages.DATE_RANGE_INVALID : codeMessages.VALIDATION_ERROR;
  return generic[subject];
}
