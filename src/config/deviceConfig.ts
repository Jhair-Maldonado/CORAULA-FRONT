// Configuración del lector simulado (FRONT #183). Solo constantes y funciones puras.
import { APP_MODE, type AppMode } from '@/config/appConfig';

/** Latido esperado por el backend (en línea si el último tiene <= 90 s). */
export const DEVICE_HEARTBEAT_INTERVAL_MS = 30_000;
/** Tope del retroceso tras un latido fallido: 30 s -> 60 s. */
export const DEVICE_HEARTBEAT_BACKOFF_MS = 60_000;
/** Duración de la lectura simulada (se sortea dentro del rango). */
export const DEVICE_READ_MIN_MS = 800;
export const DEVICE_READ_MAX_MS = 1_800;
/** Tiempo que el resultado queda en pantalla (3 a 5 s). */
export const DEVICE_RESULT_MS = 4_000;
/** Máximo de caracteres del código del alumno (backend: 1 a 50). */
export const DEVICE_STUDENT_CODE_MAX = 50;

/**
 * DECISION(#183): tasa de rechazo simulada por defecto, 1 %, para no chocar con el KPI de reconocimiento fallido (< 2 %).
 * SECURITY: la tasa vive en el cliente y no se protege (sin PIN): cualquiera con acceso al navegador puede cambiarla. Por eso el
 * control solo existe fuera de PRODUCCIÓN y el backend no confía en `result` para nada más que registrar la lectura.
 */
export const DEVICE_DEFAULT_REJECTION_RATE = 0.01;

/** El selector de tasa solo se ofrece en MOCK y LOCAL. */
export const isRejectionRateAdjustable = (mode: AppMode = APP_MODE): boolean => mode !== 'PRODUCTION';

/** Tasa efectiva: en PRODUCCIÓN siempre la predeterminada; en MOCK y LOCAL se acepta el valor pedido si está entre 0 y 1. */
export function effectiveRejectionRate(requested: number | undefined, mode: AppMode = APP_MODE): number {
  if (!isRejectionRateAdjustable(mode) || requested === undefined || !Number.isFinite(requested) || requested < 0 || requested > 1) {
    return DEVICE_DEFAULT_REJECTION_RATE;
  }
  return requested;
}

/** Bloque ficticio usado exclusivamente por los fixtures de MOCK. */
export const DEVICE_MOCK_SCHEDULE_ID = 9001;
