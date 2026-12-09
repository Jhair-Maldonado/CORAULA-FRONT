import { isAxiosError } from 'axios';
import { FORBIDDEN_ACTION_MESSAGE, isForbidden } from '@/config/permissions';
import { contractErrorCode } from '@/services/admin/contractErrors';

// PR BACK #185 (issue #145), docs/student-graduation.md: códigos de POST /management/academic-periods/{id}/graduation/preview | confirm.
// 401 y 403 nunca llevan code. Para añadir un código, agrega su estado aquí y su causa en `failureOf`.
const contractStatuses = {
  VALIDATION_ERROR: [400],
  ACADEMIC_PERIOD_NOT_FOUND: [404],
  ENROLLMENT_NOT_FOUND: [404],
  GRADUATION_PERIOD_NOT_ENDED: [409],
  GRADUATION_CANDIDATES_CHANGED: [409],
} as const satisfies Record<string, readonly number[]>;

export type StudentGraduationErrorCode = keyof typeof contractStatuses;

/** Código del contrato solo si viaja con uno de sus estados HTTP; cualquier otra cosa se ignora. */
export function studentGraduationErrorCode(error: unknown): StudentGraduationErrorCode | null {
  return contractErrorCode<StudentGraduationErrorCode>(error, contractStatuses);
}

/** Causa de un fallo, para decidir qué hace la pantalla. `UNCERTAIN`: sin respuesta, 5xx o respuesta ilegible; el resultado se desconoce. */
export type StudentGraduationFailure =
  | 'UNAUTHORIZED' | 'FORBIDDEN' | 'PERIOD_NOT_FOUND' | 'PERIOD_NOT_ENDED' | 'LIST_CHANGED' | 'UNCERTAIN' | 'OTHER';

/** El resultado de la operación se desconoce: nunca se repite sola. */
export function isUncertainGraduation(error: unknown): boolean {
  if (!isAxiosError(error)) return true;
  const status = error.response?.status;
  return status === undefined || status >= 500;
}

export function studentGraduationFailure(error: unknown): StudentGraduationFailure {
  if (isUncertainGraduation(error)) return 'UNCERTAIN';
  if (!isAxiosError(error)) return 'OTHER';
  if (isForbidden(error)) return 'FORBIDDEN';
  if (error.response?.status === 401) return 'UNAUTHORIZED';
  switch (studentGraduationErrorCode(error)) {
    case 'ACADEMIC_PERIOD_NOT_FOUND': return 'PERIOD_NOT_FOUND';
    case 'GRADUATION_PERIOD_NOT_ENDED': return 'PERIOD_NOT_ENDED';
    // Una matrícula inexistente, una solicitud inválida o un lote que cambió: la vista previa ya no sirve.
    case 'GRADUATION_CANDIDATES_CHANGED': case 'ENROLLMENT_NOT_FOUND': case 'VALIDATION_ERROR': return 'LIST_CHANGED';
    default: return 'OTHER';
  }
}

// Textos fijos: el `message` del backend nunca se muestra.
const messages: Record<StudentGraduationFailure, string> = {
  UNAUTHORIZED: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  FORBIDDEN: FORBIDDEN_ACTION_MESSAGE,
  PERIOD_NOT_FOUND: 'El periodo académico ya no existe.',
  PERIOD_NOT_ENDED: 'El periodo aún no termina: el egreso se confirma desde el día siguiente a su fecha final. Se actualizó la vista previa.',
  LIST_CHANGED: 'La lista cambió; revisa la nueva vista previa.',
  UNCERTAIN: 'No se pudo confirmar el resultado. No repitas el egreso: verifica primero el estado actual.',
  OTHER: 'No se pudo completar la operación. Intenta nuevamente.',
};

export function studentGraduationErrorMessage(error: unknown): string {
  return messages[studentGraduationFailure(error)];
}

export function studentGraduationFailureMessage(failure: StudentGraduationFailure): string {
  return messages[failure];
}
