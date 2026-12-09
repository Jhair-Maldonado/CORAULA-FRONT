import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import type { AttendanceDeviceResponse, PairAttendanceDeviceRequest, PairAttendanceDeviceResponse } from '@/types/attendanceDevicesApi';

const BASE = '/v1/management/attendance-devices';
export const DEVICE_NAME_MAX = 100;

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class AttendanceDeviceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttendanceDeviceValidationError';
  }
}

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/**
 * Dispositivos de asistencia de la Dirección (solo ADMINISTRADOR). La autorización real es del backend; la interfaz oculta lo que no
 * corresponde con `useCan('attendanceDevice.manage')`.
 */
export const attendanceDevicesService = {
  /** Lista todos los dispositivos, incluidos los revocados (sin paginar). `GET /v1/management/attendance-devices`. */
  async list(signal?: AbortSignal): Promise<AttendanceDeviceResponse[]> {
    return (await httpClient.get<AttendanceDeviceResponse[]>(BASE, { signal })).data;
  },

  /**
   * Empareja un dispositivo con una sección. Valida sin red la sección (entero positivo) y el nombre (1 a 100 caracteres tras recortar)
   * y envía únicamente `{ sectionId, name }`.
   * SECURITY: la respuesta incluye `deviceToken`, que se devuelve tal cual al llamador para mostrarlo una sola vez. Este servicio no
   * lo guarda ni lo escribe en consola, y los errores que construye nunca lo contienen.
   * @throws AttendanceDeviceValidationError si algún dato no cumple.
   */
  async pair(body: PairAttendanceDeviceRequest): Promise<PairAttendanceDeviceResponse> {
    if (!isPositiveInt(body?.sectionId)) throw new AttendanceDeviceValidationError('Elige una sección.');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 1 || name.length > DEVICE_NAME_MAX) {
      throw new AttendanceDeviceValidationError(`El nombre debe tener entre 1 y ${DEVICE_NAME_MAX} caracteres.`);
    }
    return (await httpClient.post<PairAttendanceDeviceResponse>(BASE, { sectionId: body.sectionId, name })).data;
  },

  /** Revoca un dispositivo (idempotente: repetir la acción responde 204). `POST /v1/management/attendance-devices/{id}/revoke`. */
  async revoke(id: number): Promise<void> {
    if (!isPositiveInt(id)) throw new AttendanceDeviceValidationError('El dispositivo no es válido.');
    await httpClient.post<void>(`${BASE}/${id}/revoke`);
  },
};

export type AttendanceDeviceAction = 'list' | 'pair' | 'revoke';

/** Estado HTTP de un error con respuesta; vacío si no es un error HTTP. */
export function attendanceDeviceHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Mensaje en español para el usuario. Nunca usa el `message` ni el cuerpo del backend (el cuerpo de un alta puede acompañarse de credenciales). */
export function attendanceDeviceErrorMessage(error: unknown, action: AttendanceDeviceAction = 'list'): string {
  if (error instanceof AttendanceDeviceValidationError) return error.message;
  const fallback = {
    list: 'No se pudieron cargar los dispositivos de asistencia. Intenta nuevamente.',
    pair: 'No se pudo emparejar el dispositivo. Intenta nuevamente.',
    revoke: 'No se pudo revocar el dispositivo. Intenta nuevamente.',
  }[action];
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  switch (error.response.status) {
    case 400: return action === 'pair' ? 'Revisa la sección y el nombre del dispositivo.' : fallback;
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    // El 403 del backend no trae `code`: se decide por el estado.
    case 403: return action === 'list' ? 'No tienes permiso para consultar los dispositivos de asistencia.' : FORBIDDEN_ACTION_MESSAGE;
    case 404: return action === 'pair' ? 'La sección ya no está disponible.' : action === 'revoke' ? 'El dispositivo ya no está disponible.' : fallback;
    default: return fallback;
  }
}
