import type { DeviceCaptureResponse, DeviceErrorKind, DeviceHeartbeatResponse } from '@/types/deviceAttendanceApi';

export const DEVICE_NAME_FALLBACK = 'Lector sin nombre';

const timeFormat = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Hora «08:05» en America/Lima; vacío si el valor falta o no es una fecha válida (R11). */
export function formatDeviceTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
}

/** Nombre del lector para la cabecera: sin id ni estado crudo (R8); un nombre vacío se reemplaza. */
export function toDeviceName(view: Pick<DeviceHeartbeatResponse, 'name'> | null | undefined): string {
  const name = typeof view?.name === 'string' ? view.name.trim() : '';
  return name || DEVICE_NAME_FALLBACK;
}

/** Tono del resultado: define icono y colores; el texto siempre acompaña (no solo color). */
export type CaptureTone = 'success' | 'late' | 'info' | 'failure';

export interface CaptureView {
  tone: CaptureTone;
  /** Texto principal grande. */
  title: string;
  /** «08:05» cuando se registró; sin nombre del alumno (D6, privacidad de menores). */
  time: string;
}

const withTime = (title: string, time: string): CaptureView['title'] => (time ? `${title} · ${time}` : title);

/**
 * Resultado de una captura aceptada (200). DECISION(#183): por privacidad de menores el resultado no muestra el nombre del alumno
 * (D6): solo «Registrado · 08:05». `FAILURE` es el rechazo simulado; un `status` ausente en un éxito se muestra como «Registrado».
 */
export function toCaptureView(response: DeviceCaptureResponse | null | undefined): CaptureView {
  if (response?.result !== 'SUCCESS') return { tone: 'failure', title: 'No reconocido, intente de nuevo', time: '' };
  const time = formatDeviceTime(response.recordedAt);
  return response.status === 'TARDANZA'
    ? { tone: 'late', title: withTime('Registrado con tardanza', time), time }
    : { tone: 'success', title: withTime('Registrado', time), time };
}

/** Mensaje de un error de captura. El 401 no pasa por aquí: lo atiende el hook (dispositivo revocado). */
export function toCaptureErrorView(kind: DeviceErrorKind): CaptureView {
  switch (kind) {
    case 'duplicate': return { tone: 'info', title: 'Ya estaba registrado', time: '' };
    case 'closed': return { tone: 'info', title: 'No hay clase abierta en este momento', time: '' };
    case 'scope': return { tone: 'failure', title: 'Código no reconocido en esta aula', time: '' };
    case 'invalid': return { tone: 'failure', title: 'Revise el código del alumno', time: '' };
    case 'network': return { tone: 'failure', title: 'Sin conexión. Intente de nuevo', time: '' };
    case 'rateLimited': return { tone: 'failure', title: 'Demasiadas solicitudes. Espera antes de consultar de nuevo', time: '' };
    default: return { tone: 'failure', title: 'No se pudo registrar. Intente de nuevo', time: '' };
  }
}

/** Mensajes de sesión controlados por el frontend, sin propagar detalles del servidor. */
export function toSessionErrorMessage(kind: DeviceErrorKind): string {
  if (kind === 'network') return 'No se pudo consultar la clase. Revisa tu conexión y consulta de nuevo.';
  if (kind === 'rateLimited') return 'Demasiadas solicitudes. Espera antes de consultar de nuevo.';
  return 'No se pudo consultar la clase. Consulta de nuevo.';
}

/** Mensaje de un error al activar el dispositivo con un código. */
export function toActivationErrorMessage(kind: DeviceErrorKind): string {
  switch (kind) {
    case 'unauthorized': return 'El código no es válido o ya fue revocado. Pide uno nuevo a la Dirección.';
    case 'network': return 'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.';
    default: return 'No se pudo activar el dispositivo. Intenta de nuevo.';
  }
}

export const TOKEN_FORMAT_MESSAGE = 'El código debe tener 43 caracteres: letras, números, guion y guion bajo.';
