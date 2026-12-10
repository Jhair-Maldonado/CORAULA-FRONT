/**
 * Contrato de /api/v1/devices/** (backend `DeviceAttendanceController`, BIO-SIM-PANTALLA, FRONT #183).
 * Canal propio del lector: se autentica con la cabecera `X-Device-Token`, nunca con el JWT de usuario.
 */
import type { AttendanceDeviceResponse } from '@/types/attendanceDevicesApi';

/** Respuesta de `POST /api/v1/devices/heartbeat`: el mismo `AttendanceDeviceView` que lista la Dirección. */
export type DeviceHeartbeatResponse = AttendanceDeviceResponse;

/** Respuesta de POST /api/v1/devices/attendance/session, sin cuerpo. */
export type DeviceAttendanceSession = { open: false } | {
  open: true;
  scheduleId: number;
  courseName: string;
  startsAt: string;
  endsAt: string;
};

export type DeviceCaptureResultApi = 'SUCCESS' | 'FAILURE';
export type DeviceAttendanceStatusApi = 'PRESENTE' | 'TARDANZA';

/** Cuerpo de `POST /api/v1/devices/attendance/captures`. */
export interface DeviceCaptureRequest {
  /** Bloque del horario con la sesión vigente (> 0). */
  scheduleId: number;
  /** Código del alumno (1 a 50 caracteres, no en blanco). */
  studentCode: string;
  /** Resultado de la lectura simulada, decidido por el cliente (ver docs/modulos/dispositivo-lector-simulado.md). */
  result: DeviceCaptureResultApi;
  /** Duración de la lectura simulada en milisegundos (entero >= 0). */
  latencyMs: number;
}

/** Respuesta 200 de la captura. Los tres campos finales pueden ser nulos si la lectura falló. */
export interface DeviceCaptureResponse {
  result: DeviceCaptureResultApi;
  attendanceId: number | null;
  status: DeviceAttendanceStatusApi | null;
  recordedAt: string | null;
}

/**
 * Clasificación de un error del canal del dispositivo. Nunca se muestra el `message` del backend.
 * unauthorized: 401 (credencial inválida o revocada); scope: 403 (código ajeno o de otra sección); closed: 409 ATTENDANCE_SESSION_CLOSED;
 * duplicate: 409 ATTENDANCE_ALREADY_RECORDED; invalid: 400 o validación local; network: sin respuesta; rateLimited: 429; server: cualquier otro.
 */
export type DeviceErrorKind = 'unauthorized' | 'scope' | 'closed' | 'duplicate' | 'invalid' | 'network' | 'rateLimited' | 'server';
