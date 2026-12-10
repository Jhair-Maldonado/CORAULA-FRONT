import axios, { isAxiosError } from 'axios';
import deviceHttpClient from '@/services/device/deviceHttpClient';
import { DeviceTokenMissingError } from '@/services/device/deviceTokenStore';
import { DEVICE_STUDENT_CODE_MAX } from '@/config/deviceConfig';
import type { DeviceAttendanceSession, DeviceCaptureRequest, DeviceCaptureResponse, DeviceErrorKind, DeviceHeartbeatResponse } from '@/types/deviceAttendanceApi';

const BASE = '/v1/devices';

/** Error de validación local: se lanza antes de tocar la red. Su mensaje no contiene datos del usuario ni credenciales. */
export class DeviceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeviceValidationError';
  }
}

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isNonNegativeInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Canal del lector (`/api/v1/devices/**`), autenticado solo con `X-Device-Token` (ver `deviceHttpClient`).
 * SECURITY: ningún método recibe, devuelve ni registra la credencial; los errores se clasifican con `deviceErrorKind` y el
 * `message` o el cuerpo del backend nunca se muestran.
 */
export const deviceAttendanceService = {
  /** Clase abierta de la sección del dispositivo. Nunca recibe un horario del llamador. */
  async session(signal?: AbortSignal): Promise<DeviceAttendanceSession> {
    const { data } = await deviceHttpClient.post<DeviceAttendanceSession>(`${BASE}/attendance/session`, undefined, { signal });
    if (data?.open === false) return { open: false };
    if (data?.open !== true || !isPositiveInt(data.scheduleId)
      || typeof data.courseName !== 'string' || !data.courseName.trim()
      || typeof data.startsAt !== 'string' || !Number.isFinite(Date.parse(data.startsAt))
      || typeof data.endsAt !== 'string' || !Number.isFinite(Date.parse(data.endsAt))) {
      throw new Error('Respuesta de sesión inválida.');
    }
    return data;
  },
  /** Latido: confirma que el lector sigue vivo y devuelve su estado. `POST /v1/devices/heartbeat` (sin cuerpo). Esperado cada 30 s. */
  async heartbeat(signal?: AbortSignal): Promise<DeviceHeartbeatResponse> {
    return (await deviceHttpClient.post<DeviceHeartbeatResponse>(`${BASE}/heartbeat`, undefined, { signal })).data;
  },

  /**
   * Registra una lectura. Valida sin red `scheduleId` (entero positivo), `studentCode` (1 a 50 caracteres tras recortar),
   * `result` ('SUCCESS' o 'FAILURE') y `latencyMs` (entero >= 0), y envía únicamente esos cuatro campos (lista blanca).
   * `POST /v1/devices/attendance/captures`.
   * @throws DeviceValidationError si algún dato no cumple.
   */
  async capture(body: DeviceCaptureRequest, signal?: AbortSignal): Promise<DeviceCaptureResponse> {
    if (!isPositiveInt(body?.scheduleId)) throw new DeviceValidationError('No hay una clase abierta en este lector.');
    const studentCode = typeof body.studentCode === 'string' ? body.studentCode.trim() : '';
    if (studentCode.length < 1 || studentCode.length > DEVICE_STUDENT_CODE_MAX) {
      throw new DeviceValidationError(`El código del alumno debe tener entre 1 y ${DEVICE_STUDENT_CODE_MAX} caracteres.`);
    }
    if (body.result !== 'SUCCESS' && body.result !== 'FAILURE') throw new DeviceValidationError('Resultado de lectura no válido.');
    if (!isNonNegativeInt(body.latencyMs)) throw new DeviceValidationError('La duración de la lectura no es válida.');
    const payload: DeviceCaptureRequest = { scheduleId: body.scheduleId, studentCode, result: body.result, latencyMs: body.latencyMs };
    return (await deviceHttpClient.post<DeviceCaptureResponse>(`${BASE}/attendance/captures`, payload, { signal })).data;
  },
};

/** La petición se canceló a propósito (desmontaje, pestaña oculta): no es un fallo que mostrar. */
export const isDeviceRequestCanceled = (error: unknown): boolean => axios.isCancel(error);

/**
 * Clasifica un error del canal. SECURITY: decide solo por estado HTTP y `code`; nunca devuelve ni deja pasar el `message` ni el
 * cuerpo del backend. El 401 y el 403 del backend no traen `code`.
 */
export function deviceErrorKind(error: unknown): DeviceErrorKind {
  if (error instanceof DeviceTokenMissingError) return 'unauthorized';
  if (error instanceof DeviceValidationError) return 'invalid';
  if (!isAxiosError(error)) return 'server';
  if (!error.response) return 'network';
  const status = error.response.status;
  const code = (error.response.data as { code?: unknown } | null | undefined)?.code;
  if (status === 401) return 'unauthorized';
  if (status === 429) return 'rateLimited';
  if (status === 403) return 'scope';
  if (status === 400) return 'invalid';
  if (status === 409 && code === 'ATTENDANCE_SESSION_CLOSED') return 'closed';
  if (status === 409 && code === 'ATTENDANCE_ALREADY_RECORDED') return 'duplicate';
  return 'server';
}

/** Retry-After admite segundos o fecha HTTP. Sin cabecera válida se aplica una espera conservadora de 60 s. */
export function deviceRetryAfterMs(error: unknown, now = Date.now()): number {
  const raw = isAxiosError(error) ? error.response?.headers?.['retry-after'] : undefined;
  if (raw !== undefined && raw !== null) {
    const value = String(raw).trim();
    if (/^\d+$/.test(value) && Number.isFinite(Number(value))) return Number(value) * 1000;
    const deadline = Date.parse(value);
    if (Number.isFinite(deadline)) return Math.max(0, deadline - now);
  }
  return 60_000;
}
