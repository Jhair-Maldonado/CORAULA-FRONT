import type { CreateEvaluationCriterionInput } from '@/types/evaluationApi';

/** Clave de idempotencia del alta de un criterio, atada a la huella del cuerpo con el que se generó. */
export interface CriterionKeyState { key: string; fingerprint: string }

/**
 * Huella del cuerpo del alta: nombre y descripción normalizados (trim; vacío = null), orden, tipo y periodo.
 * El backend calcula la suya con nombre, descripción, orden y tipo; el periodo se agrega aquí para no reutilizar
 * una clave entre periodos distintos.
 */
export function criterionPayloadFingerprint(input: CreateEvaluationCriterionInput): string {
  return JSON.stringify([input.academicPeriodId, input.name.trim(), input.description?.trim() || null, input.order, input.type]);
}

/**
 * Devuelve la clave del intento actual: reutiliza `prev` si la huella no cambió (reintento del mismo alta)
 * y genera un UUID nuevo si el usuario cambió el cuerpo o no hay clave previa.
 * DECISION(FRONT #166): una clave solo se reutiliza con el mismo cuerpo; el backend responde 422 si no.
 */
export function nextIdempotencyKey(prev: CriterionKeyState | null, payload: CreateEvaluationCriterionInput): CriterionKeyState {
  const fingerprint = criterionPayloadFingerprint(payload);
  if (prev && prev.fingerprint === fingerprint) return prev;
  return { key: crypto.randomUUID(), fingerprint };
}
