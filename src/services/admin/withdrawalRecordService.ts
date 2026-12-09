// Expediente PDF de retiro o traslado (FRONT #203; PR BACK #185, issue #145; docs/modulos/admin-expediente-retiro.md).
import { isAxiosError } from 'axios';
import { FORBIDDEN_ACTION_MESSAGE, isForbidden } from '@/config/permissions';
import { GuardianContractError } from '@/lib/guardianContract';
import { pdfFileNameFromDisposition, withJsonErrorBody } from '@/lib/pdfDownload';
import { contractErrorCode } from '@/services/admin/contractErrors';
import httpClient from '@/services/httpClient';
import type { WithdrawalRecordPdf } from '@/types/withdrawalRecordApi';

// Códigos del endpoint con los estados HTTP del contrato. 401 y 403 nunca llevan code; el 500 (INTERNAL_ERROR) trae un traceId que no se muestra.
const contractStatuses = {
  VALIDATION_ERROR: [400],
  STUDENT_NOT_FOUND: [404],
  ENROLLMENT_NOT_FOUND: [404],
  REPORT_NOT_FOUND: [404],
  WITHDRAWAL_RECORD_UNAVAILABLE: [409],
  REPORT_NOT_PUBLISHED: [409],
} as const satisfies Record<string, readonly number[]>;

export type WithdrawalRecordErrorCode = keyof typeof contractStatuses;

/** Código del contrato solo si viaja con uno de sus estados HTTP; cualquier otra cosa se ignora. */
export function withdrawalRecordErrorCode(error: unknown): WithdrawalRecordErrorCode | null {
  return contractErrorCode<WithdrawalRecordErrorCode>(error, contractStatuses);
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** Nombre de respaldo sin datos personales: el backend normalmente envía `expediente-retiro-{código}-{enrollmentId}.pdf`. */
export const withdrawalRecordFallbackName = (enrollmentId: number): string => `expediente-retiro-${enrollmentId}.pdf`;

export const WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE = 'El expediente ya no está disponible para esta matrícula.';
const SESSION_EXPIRED = 'Tu sesión expiró. Vuelve a iniciar sesión.';
const NO_CONNECTION = 'No se pudo conectar con el servidor. Intenta nuevamente.';
const GENERIC = 'No se pudo generar el expediente. Intenta nuevamente.';

/**
 * Mensaje fijo para un fallo de la descarga; nunca repite el `message` del servidor ni el `traceId`.
 * 404 y 409 con un código del contrato significan que la matrícula ya no tiene expediente disponible.
 */
export function withdrawalRecordErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return GENERIC;
  const status = error.response?.status;
  if (status === undefined) return NO_CONNECTION;
  if (status === 401) return SESSION_EXPIRED;
  if (isForbidden(error)) return FORBIDDEN_ACTION_MESSAGE;
  const code = withdrawalRecordErrorCode(error);
  if (code && code !== 'VALIDATION_ERROR') return WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE;
  return GENERIC;
}

/** El fallo indica que la matrícula cambió o no existe (404/409 del contrato): conviene recargar la ficha en vez de reintentar. */
export function withdrawalRecordRequiresReload(error: unknown): boolean {
  const code = withdrawalRecordErrorCode(error);
  return code !== null && code !== 'VALIDATION_ERROR';
}

export const withdrawalRecordService = {
  /**
   * `GET /v1/management/students/{studentId}/enrollments/{enrollmentId}/withdrawal-record.pdf`: PDF como blob con el JWT.
   * Exige 200, blob no vacío y `application/pdf`; los errores JSON llegan como Blob y se convierten para leer su `code`.
   * Cada descarga queda auditada en el backend: no se repite sola. Ids inválidos lanzan `Error` sin llamar al backend.
   */
  async download(studentId: number, enrollmentId: number, options: { signal?: AbortSignal } = {}): Promise<WithdrawalRecordPdf> {
    if (!isId(studentId)) throw new Error('El ID del estudiante debe ser un entero positivo.');
    if (!isId(enrollmentId)) throw new Error('El ID de la matrícula debe ser un entero positivo.');
    let response;
    try {
      response = await httpClient.get<unknown>(`/v1/management/students/${studentId}/enrollments/${enrollmentId}/withdrawal-record.pdf`, {
        responseType: 'blob', headers: { Accept: 'application/pdf' }, signal: options.signal,
      });
    } catch (error) {
      throw await withJsonErrorBody(error);
    }
    const blob = response.data;
    const type = String(response.headers?.['content-type'] ?? '');
    if (response.status !== 200 || !(blob instanceof Blob) || blob.size === 0 || !/^application\/pdf\b/i.test(type)) {
      throw new GuardianContractError('expediente de retiro');
    }
    return { blob, fileName: pdfFileNameFromDisposition(response.headers?.['content-disposition'], withdrawalRecordFallbackName(enrollmentId)) };
  },
};
