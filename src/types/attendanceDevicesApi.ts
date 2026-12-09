/** Contrato de /api/v1/management/attendance-devices (backend `ManagementAttendanceDevicesController`, BIO-SIM-GESTION). */

export type AttendanceDeviceStateApi = 'ACTIVE' | 'REVOKED';

/** Dispositivo de asistencia tal como lo devuelve el backend (`AttendanceDeviceView`). */
export interface AttendanceDeviceResponse {
  id: number;
  sectionId: number;
  name: string;
  state: AttendanceDeviceStateApi;
  /** Id del usuario que lo emparejó. La interfaz no lo muestra (R8): el backend no expone su nombre. */
  pairedBy: number;
  pairedAt: string;
  revokedAt: string | null;
  lastHeartbeat: string | null;
  /** El backend lo calcula: ACTIVE y último latido en los últimos 90 s. El cliente no lo recalcula. */
  online: boolean;
}

/** Cuerpo de `POST /attendance-devices`: `sectionId` > 0 y `name` no vacío de hasta 100 caracteres. */
export interface PairAttendanceDeviceRequest {
  sectionId: number;
  name: string;
}

/**
 * Respuesta 201 del emparejamiento. SECURITY: `deviceToken` es la credencial del dispositivo y se entrega una sola vez;
 * la respuesta lleva `Cache-Control: no-store`. No se guarda, no se registra y no se incluye en errores.
 */
export interface PairAttendanceDeviceResponse {
  device: AttendanceDeviceResponse;
  deviceToken: string;
}
