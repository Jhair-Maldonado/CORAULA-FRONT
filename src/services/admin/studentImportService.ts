import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { accountAssistanceCodeMessage, accountAssistanceErrorCode } from '@/services/admin/accountAssistanceService';
import { contractErrorCode } from '@/services/admin/contractErrors';
import type { StudentImportConfirmation, StudentImportHttpError, StudentImportPreview } from '@/types/studentImport';

async function upload<T>(action: 'preview' | 'confirm', file: File): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  const response = await httpClient.post<T>(
    `/v1/management/students/import/${action}`,
    form,
    // Override the client's JSON default; browser supplies multipart boundary.
    { headers: { 'Content-Type': undefined } },
  );
  return response.data;
}

export const studentImportService = {
  preview: (file: File) => upload<StudentImportPreview>('preview', file),
  confirm: (file: File) => upload<StudentImportConfirmation>('confirm', file),
};

// Confirmar llama al reenvío de credenciales por fila (BACK #163), así que además de este code propio puede responder los
// 409/503 de ese contrato (con {error, code, message} y sin vista previa).
const importContractStatuses = { IMPORT_DATABASE_CONFLICT: [409] } as const;
const importNotConfirmed = ' No se confirmó la importación; revisa el listado de alumnos antes de volver a cargar el archivo.';

/** Texto de error de la importación: decide por `code` antes que por `message`; nunca muestra el `message` de un code conocido. */
export function studentImportErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return 'No se pudo completar la solicitud. Intenta nuevamente.';
  if (contractErrorCode(error, importContractStatuses)) return 'Los datos cambiaron mientras se confirmaba la importación. Obtén una nueva vista previa y vuelve a intentarlo.';
  const code = accountAssistanceErrorCode(error);
  if (code && code !== 'VALIDATION_ERROR') return accountAssistanceCodeMessage(code) + importNotConfirmed;
  const status = error.response?.status;
  const body: unknown = error.response?.data;
  // Defensive extraction, without declaring an unconfirmed error-envelope contract.
  const message = typeof body === 'string' ? body :
    body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
      ? body.message : null;
  if (status === 400) return message || 'El archivo o su estructura no son válidos.';
  if (status === 401) return 'La sesión no permite completar la solicitud.';
  if (status === 403) return FORBIDDEN_ACTION_MESSAGE;
  if (status === 409) return message || 'Existe un conflicto al confirmar la matrícula. Revisa el archivo.';
  // SECURITY: un 5xx sin code conocido nunca muestra el message del backend.
  if (status !== undefined && status >= 500) return 'No se pudo conectar o completar la solicitud. Intenta nuevamente.';
  return message ? `${message} — Intenta nuevamente.` : 'No se pudo conectar o completar la solicitud. Intenta nuevamente.';
}

export function studentImportErrorPreview(error: unknown): StudentImportPreview | null {
  if (!isAxiosError<StudentImportHttpError>(error) ||
      ![400, 409].includes(error.response?.status ?? 0)) return null;
  return error.response?.data?.preview ?? null;
}
