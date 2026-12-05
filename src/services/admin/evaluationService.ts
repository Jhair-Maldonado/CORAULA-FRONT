import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import httpClient from '@/services/httpClient';
import { isAxiosError } from 'axios';
import { parseBimesterResponse, parseBimestersResponse } from '@/lib/manualGradesContract';
import type { Bimester, BimesterInput, EvaluationConfiguration, EvaluationCriterion, CreateEvaluationCriterionInput, UpdateEvaluationCriterionInput } from '@/types/evaluationApi';
const base = '/v1/management';
export const evaluationService = {
  async getCriteria(courseId: string | number, academicPeriodId: number): Promise<EvaluationConfiguration> {
    return (await httpClient.get<EvaluationConfiguration>(`${base}/courses/${encodeURIComponent(courseId)}/evaluation-criteria`, { params: { academicPeriodId } })).data;
  },
  async getBimesters(periodId: number): Promise<Bimester[]> {
    const rows = parseBimestersResponse((await httpClient.get<unknown>(`${base}/academic-periods/${periodId}/bimesters`)).data);
    if (rows.some(b => b.academicPeriodId !== periodId)) throw new Error('La lista no corresponde al periodo solicitado.');
    return rows;
  },
  async openBimester(id: number): Promise<Bimester> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('El ID del bimestre debe ser un entero positivo.');
    const response = await httpClient.post<unknown>(`${base}/bimesters/${id}/open`);
    if (response.status !== 200) throw new Error('La respuesta de apertura no pudo confirmarse.');
    const bimester = parseBimesterResponse(response.data);
    if (bimester.id !== id || bimester.status !== 'ABIERTO') throw new Error('La respuesta de apertura no corresponde al bimestre solicitado.');
    return bimester;
  },
  async annulBimester(id: number, reason: string): Promise<Bimester> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('El ID del bimestre debe ser un entero positivo.');
    const trimmed = reason.trim();
    if (!trimmed) throw new Error('El motivo de anulación es obligatorio.');
    const response = await httpClient.post<unknown>(`${base}/bimesters/${id}/annul`, { reason: trimmed });
    if (response.status !== 200) throw new Error('La respuesta de anulación no pudo confirmarse.');
    const bimester = parseBimesterResponse(response.data);
    if (bimester.id !== id || bimester.status !== 'ANULADO') throw new Error('La respuesta de anulación no corresponde al bimestre solicitado.');
    return bimester;
  },
  async getCriterion(criterionId: number): Promise<EvaluationCriterion> {
    return (await httpClient.get<EvaluationCriterion>(`${base}/evaluation-criteria/${criterionId}`)).data;
  },
  /**
   * Crea un criterio (POST /v1/management/courses/{courseId}/evaluation-criteria).
   * Envía `Idempotency-Key`: con la misma clave y el mismo cuerpo el backend responde 200 con el criterio ya creado
   * (201 si es nuevo). Errores: 409 IDEMPOTENCY_KEY_IN_PROGRESS, 409 CRITERION_NAME_DUPLICATE, 422 IDEMPOTENCY_KEY_REUSED
   * (misma clave con otro cuerpo) y 400 IDEMPOTENCY_KEY_INVALID. Ver `criterionSaveError`.
   */
  async createCriterion(courseId: string | number, input: CreateEvaluationCriterionInput, idempotencyKey: string): Promise<EvaluationCriterion> {
    return (await httpClient.post<EvaluationCriterion>(`${base}/courses/${encodeURIComponent(courseId)}/evaluation-criteria`, input, { headers: { 'Idempotency-Key': idempotencyKey } })).data;
  },
  /** Edita un criterio (PATCH /v1/management/evaluation-criteria/{id}). El PATCH no acepta `Idempotency-Key`. Puede responder 409 CRITERION_NAME_DUPLICATE al renombrar o reactivar. */
  async updateCriterion(criterionId: number, input: UpdateEvaluationCriterionInput): Promise<EvaluationCriterion> {
    return (await httpClient.patch<EvaluationCriterion>(`${base}/evaluation-criteria/${criterionId}`, input)).data;
  },
  async createBimester(periodId: number, input: BimesterInput): Promise<Bimester> {
    return (await httpClient.post<Bimester>(`${base}/academic-periods/${periodId}/bimesters`, input)).data;
  },
  async updateBimester(id: number, input: Omit<BimesterInput, 'number'>): Promise<Bimester> {
    return (await httpClient.patch<Bimester>(`${base}/bimesters/${id}`, input)).data;
  },
};

export function bimesterOpeningErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return 'La apertura no pudo confirmarse. Actualiza la lista antes de volver a intentar.';
  switch (error.response?.status) {
    case 400: return 'El identificador del bimestre no es válido. Actualiza la lista.';
    case 401: return 'Tu sesión ha expirado. Vuelve a iniciar sesión.';
    case 403: return 'No tienes autorización para abrir bimestres.';
    case 404: return 'El bimestre o periodo ya no está disponible.';
    case 409: return 'No se puede abrir: el estado del bimestre o su periodo pudo haber cambiado. Se consultará nuevamente la lista.';
    default: return 'La operación no está confirmada. Consulta el estado antes de intentar otra apertura.';
  }
}

// Catalog controllers (#43) add a machine-readable code; 401/403 bodies never carry one.
export function catalogErrorCode(error: unknown): string | null {
  const body: unknown = isAxiosError(error) ? error.response?.data : undefined;
  return body && typeof body === 'object' && 'code' in body && typeof body.code === 'string' ? body.code : null;
}

const annulmentCodeMessages: Record<string, string> = {
  BIMESTER_HAS_DEPENDENCIES: 'No se puede anular: el bimestre ya tiene información académica registrada (notas, actividades, participaciones o resultados).',
  BIMESTER_STATE_CONFLICT: 'No se puede anular: solo se anulan bimestres Planificados o Abiertos, y su estado pudo haber cambiado.',
  REASON_REQUIRED: 'Ingresa el motivo de la anulación.',
  INVALID_REQUEST: 'La solicitud de anulación no es válida. Actualiza la lista.',
  RESOURCE_NOT_FOUND: 'El bimestre ya no está disponible.',
  ACADEMIC_CATALOG_CONFLICT: 'No se puede anular por un conflicto con la configuración académica. Actualiza la lista.',
  INTERNAL_ERROR: 'El servidor no pudo completar la anulación. Consulta el estado antes de volver a intentar.',
};

export function bimesterAnnulmentErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return 'La anulación no pudo confirmarse. Revisa el estado en la lista antes de volver a intentar.';
  if (!error.response) return 'No se recibió respuesta del servidor: el resultado de la anulación es incierto. Revisa el estado en la lista antes de volver a intentar.';
  if (error.response.status === 401) return 'Tu sesión ha expirado. Vuelve a iniciar sesión.';
  if (error.response.status === 403) return FORBIDDEN_ACTION_MESSAGE;
  const code = catalogErrorCode(error);
  if (code && annulmentCodeMessages[code]) return annulmentCodeMessages[code];
  if (error.response.status === 409) return 'No se puede anular: el bimestre cambió o entra en conflicto con otro registro. Actualiza la lista.';
  return 'La anulación no está confirmada. Consulta el estado antes de volver a intentar.';
}

export type CriterionSaveErrorKind = 'uncertain' | 'nameDuplicate' | 'reload' | 'error';

/**
 * Traduce el fallo de guardar un criterio (alta o edición) a un aviso para la pantalla.
 * - Sin respuesta (ECONNABORTED, ETIMEDOUT, ERR_NETWORK) en el alta, o 409 IDEMPOTENCY_KEY_IN_PROGRESS → `uncertain`: el servidor pudo guardar el criterio.
 * - 409 CRITERION_NAME_DUPLICATE → `nameDuplicate`, con el mensaje del backend, para mostrarlo junto al campo Nombre.
 * - 422 IDEMPOTENCY_KEY_REUSED → `reload`: la clave se regenera y se pide actualizar la lista.
 * - Cualquier otro caso → `error`, con `evaluationErrorMessage` (incluye el 409 de orden duplicado, que no trae code).
 * DECISION(FRONT #166): todo POST sin respuesta es incierto, sin distinguir tiempo de espera de red caída.
 */
export function criterionSaveError(error: unknown, operation: 'create' | 'update' = 'create'): { kind: CriterionSaveErrorKind; text: string } {
  if (isAxiosError(error) && !error.response && operation === 'create') {
    return { kind: 'uncertain', text: 'El servidor sigue procesando. Puede que el criterio ya se haya guardado: actualiza la lista antes de volver a intentar.' };
  }
  const code = catalogErrorCode(error);
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status === 409 && code === 'IDEMPOTENCY_KEY_IN_PROGRESS') return { kind: 'uncertain', text: 'Otra solicitud igual aún se está procesando. Actualiza la lista en unos segundos.' };
  if (status === 409 && code === 'CRITERION_NAME_DUPLICATE') {
    const body: unknown = isAxiosError(error) ? error.response?.data : undefined;
    const message = body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' ? body.message.trim() : '';
    return { kind: 'nameDuplicate', text: message || 'Ya existe un criterio activo con ese nombre en este curso y periodo' };
  }
  if (status === 422 && code === 'IDEMPOTENCY_KEY_REUSED') return { kind: 'reload', text: 'Los datos cambiaron desde el intento anterior. Actualiza la lista y revisa antes de guardar.' };
  return { kind: 'error', text: evaluationErrorMessage(error) };
}

export function evaluationErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return 'No se pudo completar la solicitud. Intenta nuevamente.';
  if (!error.response) return 'No se pudo conectar con el servidor. Revisa tu conexión e intenta nuevamente.';
  if (error.response.status === 401) return 'Tu sesión ha expirado. Vuelve a iniciar sesión.';
  if (error.response.status === 403) return 'No tienes permiso para acceder a esta configuración.';
  const body: unknown = error.response.data;
  if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' && body.message.trim()) {
    const details = 'details' in body && Array.isArray(body.details) ? body.details
      .filter((detail): detail is { field: string; message: string } => !!detail && typeof detail === 'object' && typeof detail.field === 'string' && typeof detail.message === 'string')
      .map(detail => `${detail.field}: ${detail.message}`).join('. ') : '';
    return details ? `${body.message}. ${details}` : body.message;
  }
  if (error.response.status === 404) return 'No se encontró el curso, periodo o bimestre solicitado.';
  if (error.response.status === 409) return 'La configuración cambió o entra en conflicto con otro registro. Actualiza la lista y revisa los datos.';
  if (error.response.status === 400 || error.response.status === 422) return 'Revisa los campos de configuración y el periodo seleccionado.';
  return 'No se pudo completar la solicitud. Intenta nuevamente.';
}
