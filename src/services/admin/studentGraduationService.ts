import httpClient from '@/services/httpClient';
import { isIsoDate } from '@/services/admin/enrollmentsService';
import type {
  GraduationConfirmResponse, GraduationPreviewResponse, GraduationPreviewRow, GraduationResultRow,
} from '@/types/studentGraduationApi';

// PR BACK #185 (issue #145): egreso de 5.º de secundaria por lote. Solo ADMINISTRADOR (acción `student.graduate`).
const base = (periodId: number) => `/v1/management/academic-periods/${periodId}/graduation`;

/** La respuesta no tiene la forma del contrato o no corresponde a lo solicitado. Tras un POST el resultado real se desconoce. */
export class GraduationContractError extends Error {
  constructor(message: string) { super(message); this.name = 'GraduationContractError'; }
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

function checkPeriodId(id: number) {
  if (!isId(id)) throw new Error('El ID del periodo académico debe ser un entero positivo.');
}

function parsePreviewRow(value: unknown, candidate: boolean): GraduationPreviewRow {
  const row = value as Record<string, unknown> | null;
  if (!row || typeof row !== 'object' || !isId(row.enrollmentId) || !isId(row.studentId) || !Number.isSafeInteger(row.grade)
    || !(row.fullName === null || typeof row.fullName === 'string') || !(row.section === null || typeof row.section === 'string')
    || !(row.exclusionReason === null || typeof row.exclusionReason === 'string')
    || (candidate ? row.exclusionReason !== null : row.exclusionReason === null)) {
    throw new GraduationContractError('Fila de la vista previa de egreso inesperada.');
  }
  return {
    enrollmentId: row.enrollmentId, studentId: row.studentId, fullName: row.fullName as string | null, grade: row.grade as number,
    section: row.section as string | null, exclusionReason: row.exclusionReason as string | null,
  };
}

// R11: en `alreadyGraduated` las fechas pueden venir nulas o ausentes; en `graduated` son obligatorias.
const validDate = (value: unknown, required: boolean) => (value === null || value === undefined) ? !required : typeof value === 'string' && isIsoDate(value);

function parseResultRows(value: unknown, requireDates: boolean): GraduationResultRow[] {
  if (!Array.isArray(value)) throw new GraduationContractError('Resultado de egreso inesperado.');
  return value.map(item => {
    const row = item as Record<string, unknown> | null;
    if (!row || typeof row !== 'object' || !isId(row.enrollmentId) || !isId(row.studentId)
      || !validDate(row.graduationDate, requireDates) || !validDate(row.accessUntil, requireDates)) {
      throw new GraduationContractError('Fila del resultado de egreso inesperada.');
    }
    return { enrollmentId: row.enrollmentId, studentId: row.studentId, graduationDate: (row.graduationDate ?? null) as string | null, accessUntil: (row.accessUntil ?? null) as string | null };
  });
}

export const studentGraduationService = {
  /** Vista previa, solo lectura y sin cuerpo. Valida la forma y que corresponda al periodo pedido. */
  async preview(periodId: number, signal?: AbortSignal): Promise<GraduationPreviewResponse> {
    checkPeriodId(periodId);
    const data = (await httpClient.post<unknown>(`${base(periodId)}/preview`, undefined, { signal })).data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object' || data.academicPeriodId !== periodId || typeof data.canConfirm !== 'boolean'
      || !Array.isArray(data.candidates) || !Array.isArray(data.excluded)) {
      throw new GraduationContractError('La vista previa de egreso no corresponde al periodo solicitado.');
    }
    const candidates = data.candidates.map(row => parsePreviewRow(row, true));
    const excluded = data.excluded.map(row => parsePreviewRow(row, false));
    const ids = [...candidates, ...excluded].map(row => row.enrollmentId);
    if (new Set(ids).size !== ids.length) throw new GraduationContractError('La vista previa de egreso repite matrículas.');
    return { academicPeriodId: periodId, canConfirm: data.canConfirm, candidates, excluded };
  },

  /**
   * Confirma el egreso de exactamente las matrículas enviadas (la lista no se amplía en el servidor). Atómico: ante un cambio responde 409 y no egresa a nadie.
   * Exige que `graduated` y `alreadyGraduated` juntos cubran, sin sobrar ni faltar, lo enviado.
   */
  async confirm(periodId: number, enrollmentIds: readonly number[]): Promise<GraduationConfirmResponse> {
    checkPeriodId(periodId);
    if (!enrollmentIds.length || !enrollmentIds.every(isId) || new Set(enrollmentIds).size !== enrollmentIds.length) {
      throw new Error('Las matrículas a egresar deben ser enteros positivos, únicos y al menos una.');
    }
    // Lista blanca: solo `enrollmentIds`.
    const data = (await httpClient.post<unknown>(`${base(periodId)}/confirm`, { enrollmentIds: [...enrollmentIds] })).data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') throw new GraduationContractError('Resultado de egreso inesperado.');
    const graduated = parseResultRows(data.graduated, true);
    const alreadyGraduated = parseResultRows(data.alreadyGraduated, false);
    const returned = [...graduated, ...alreadyGraduated].map(row => row.enrollmentId);
    if (returned.length !== enrollmentIds.length || new Set(returned).size !== returned.length || !returned.every(id => enrollmentIds.includes(id))) {
      throw new GraduationContractError('El resultado del egreso no coincide con las matrículas enviadas.');
    }
    return { graduated, alreadyGraduated };
  },
};
