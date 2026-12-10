// Canal del dispositivo (/v1/devices/**, FRONT #183): réplica de DeviceAttendanceController. Rutas sin roles: se autentican con
// `X-Device-Token` (43 caracteres), no con el JWT de usuario. Todos los datos son ficticios.
import { DEVICE_MOCK_SCHEDULE_ID } from '@/config/deviceConfig';
import type { DeviceAttendanceSession } from '@/types/deviceAttendanceApi';
import { asObject, fail, ok, type MockRoute } from '../mockHttp';
import { mockDeviceToken, type MockStore } from './shared';

/** Códigos de alumno ficticios para recorrer cada respuesta en MOCK. Cualquier otro código responde 403 (código ajeno). */
export const MOCK_DEVICE_STUDENT_CODES = {
  present: 'C26000057',
  late: 'C26000059',
  otherSection: 'C26000900',
  closed: 'C26000901',
  duplicate: 'C26000902',
} as const;

/** Códigos de la sección del lector simulado que sí pueden registrarse. */
const REGISTRABLE = new Set<string>([MOCK_DEVICE_STUDENT_CODES.present, MOCK_DEVICE_STUDENT_CODES.late]);

/** Capturas aceptadas por almacén: `${deviceId}|${scheduleId}|${código}`. */
const recorded = new WeakMap<MockStore, Set<string>>();

/** Estado de sesión por almacén para fixtures y pruebas, sin controles en la pantalla real. */
const sessions = new WeakMap<MockStore, DeviceAttendanceSession>();
export function setMockDeviceSession(store: MockStore, session: DeviceAttendanceSession): void {
  sessions.set(store, session);
}
export const MOCK_DEVICE_OPEN_SESSION: DeviceAttendanceSession & { open: true } = {
  open: true, scheduleId: DEVICE_MOCK_SCHEDULE_ID, courseName: 'Matemática',
  startsAt: '2026-12-10T13:00:00Z', endsAt: '2026-12-10T14:30:00Z',
};

/** Dispositivo ACTIVE cuyo código coincide con la cabecera; undefined si falta, es otro o está revocado (401 sin code). */
function authenticate(store: MockStore, headers: Record<string, string>) {
  const token = headers['x-device-token'];
  if (!token) return undefined;
  return store.attendanceDevices.find(device => device.state === 'ACTIVE' && mockDeviceToken(device.id) === token);
}

const unauthorized = () => fail(401, 'Se requiere autenticación.');

export const deviceRoutes: MockRoute[] = [
  {
    method: 'POST', pattern: '/v1/devices/attendance/session',
    handler: ({ store, headers }) => {
      if (!authenticate(store, headers)) return unauthorized();
      return ok(sessions.get(store) ?? MOCK_DEVICE_OPEN_SESSION);
    },
  },
  {
    // Sin cuerpo. Responde el AttendanceDeviceView con el latido y `online` actualizados.
    method: 'POST', pattern: '/v1/devices/heartbeat',
    handler: ({ store, headers }) => {
      const device = authenticate(store, headers);
      if (!device) return unauthorized();
      device.lastHeartbeat = store.now().toISOString();
      device.online = true;
      return ok({ ...device });
    },
  },
  {
    // 400 de validación antes de resolver el código. 409 cerrada/duplicada con `code`; 403 sin `code` para un código ajeno.
    method: 'POST', pattern: '/v1/devices/attendance/captures',
    handler: ({ store, headers, body }) => {
      const device = authenticate(store, headers);
      if (!device) return unauthorized();
      const { scheduleId, studentCode, result, latencyMs } = asObject(body);
      const code = typeof studentCode === 'string' ? studentCode.trim() : '';
      const valid = typeof scheduleId === 'number' && Number.isSafeInteger(scheduleId) && scheduleId > 0
        && code.length >= 1 && code.length <= 50
        && (result === 'SUCCESS' || result === 'FAILURE')
        && typeof latencyMs === 'number' && Number.isSafeInteger(latencyMs) && latencyMs >= 0;
      if (!valid) return fail(400, 'Solicitud de captura inválida.', 'VALIDATION_ERROR');
      const session = sessions.get(store) ?? MOCK_DEVICE_OPEN_SESSION;
      if (!session.open || scheduleId !== session.scheduleId || code === MOCK_DEVICE_STUDENT_CODES.closed) {
        return fail(409, 'La sesión de asistencia no está abierta.', 'ATTENDANCE_SESSION_CLOSED');
      }
      if (!REGISTRABLE.has(code) && code !== MOCK_DEVICE_STUDENT_CODES.duplicate) return fail(403, 'No tienes permiso para este recurso.');
      const key = `${device.id}|${scheduleId}|${code}`;
      const seen = recorded.get(store) ?? new Set<string>();
      recorded.set(store, seen);
      if (code === MOCK_DEVICE_STUDENT_CODES.duplicate || seen.has(key)) {
        return fail(409, 'La asistencia ya fue registrada.', 'ATTENDANCE_ALREADY_RECORDED');
      }
      const recordedAt = store.now().toISOString();
      if (result === 'FAILURE') return ok({ result: 'FAILURE', attendanceId: null, status: null, recordedAt });
      seen.add(key);
      return ok({ result: 'SUCCESS', attendanceId: store.nextId(), status: code === MOCK_DEVICE_STUDENT_CODES.late ? 'TARDANZA' : 'PRESENTE', recordedAt });
    },
  },
];
