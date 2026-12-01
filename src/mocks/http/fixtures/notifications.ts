// Rutas simuladas de la bandeja de notificaciones (/v1/me/notifications), para los cinco roles (FRONT #185, RFC-026).
// Réplica de NotificationsController: cada usuario solo ve su bandeja, de la más reciente a la más antigua; marcar como leída
// conserva la primera fecha de lectura (idempotente) y una notificación ajena o inexistente responde 404 NOTIFICATION_NOT_FOUND.
import type { BackendRole } from '@/types';
import type { NotificationResponse } from '@/types/notificationsApi';
import { fail, ok, pageOf, pageParams, type MockRoute } from '../mockHttp';

const ALL_ROLES: readonly BackendRole[] = ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'];
const MAX_PAGE = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERIC_BODY = 'Hay una nueva notificación disponible. Ingresa a CORAULA para consultarla.';
const HOUR_MS = 3_600_000;

/** Bandejas por rol: el store las guarda en memoria y PATCH las modifica. */
export type MockNotifications = Record<BackendRole, NotificationResponse[]>;

/** UUID ficticio y estable: `block` distingue el rol y `n` la notificación. */
export const mockNotificationId = (block: number, n: number): string =>
  `7a110000-0000-4000-8000-${String(block).padStart(4, '0')}${String(n).padStart(8, '0')}`;

/** Siembra los datos ficticios de cada rol, con fechas relativas a `now` (la hora del store). */
export function seedNotifications(now: Date): MockNotifications {
  const make = (block: number) => {
    let n = 0;
    return (hoursAgo: number, type: string, priority: string, title: string, body: string, read: boolean, resource: NotificationResponse['resource'] = null): NotificationResponse => {
      const createdAt = new Date(now.getTime() - hoursAgo * HOUR_MS);
      return {
        id: mockNotificationId(block, ++n), type, priority, title, body, createdAt: createdAt.toISOString(),
        readAt: read ? new Date(createdAt.getTime() + HOUR_MS / 2).toISOString() : null, resource,
      };
    };
  };
  const apoderado = make(1), alumno = make(2), docente = make(3), admin = make(4), directivo = make(5);
  return {
    APODERADO: [
      apoderado(0.1, 'ATTENDANCE_RECORDED', 'HIGH', 'Asistencia registrada', GENERIC_BODY, false, { type: 'ATTENDANCE', id: 9001 }),
      apoderado(3, 'INCIDENT_REGISTERED', 'MEDIUM', 'Incidencia registrada', GENERIC_BODY, false, { type: 'INCIDENT', id: 9002 }),
      apoderado(30, 'JUSTIFICATION_DECIDED', 'LOW', 'Justificación revisada', GENERIC_BODY, false, { type: 'ATTENDANCE', id: 9003 }),
      apoderado(200, 'BIMESTER_REPORT_PUBLISHED', 'LOW', 'Libreta publicada', GENERIC_BODY, true, { type: 'BIMESTER', id: 13 }),
    ],
    ESTUDIANTE: [
      alumno(1, 'ACTIVITY_PUBLISHED', 'LOW', 'Nueva actividad publicada', GENERIC_BODY, false, { type: 'ACTIVITY', id: 9101 }),
      alumno(26, 'MATERIAL_PUBLISHED', 'LOW', 'Nuevo material publicado', GENERIC_BODY, false, { type: 'MATERIAL', id: 9102 }),
      alumno(200, 'BIMESTER_REPORT_PUBLISHED', 'LOW', 'Libreta publicada', GENERIC_BODY, true, { type: 'BIMESTER', id: 13 }),
    ],
    DOCENTE: [
      docente(2, 'GRADE_DEADLINE_APPROACHING', 'MEDIUM', 'Plazo de notas próximo', 'El plazo de registro de notas está por vencer. Consulta CORAULA.', false, { type: 'SECTION_COURSE', id: 301 }),
      docente(50, 'JUSTIFICATION_DECIDED', 'LOW', 'Justificación revisada', GENERIC_BODY, true, { type: 'ATTENDANCE', id: 9201 }),
    ],
    ADMINISTRADOR: [
      admin(4, 'SECURITY_ALERT', 'EMERGENCY', 'Alerta de seguridad', 'Se detectó actividad inusual. Revisa las alertas de seguridad en CORAULA.', false),
    ],
    DIRECTIVO: [
      directivo(80, 'JUSTIFICATION_DECIDED', 'LOW', 'Justificación revisada', GENERIC_BODY, true, { type: 'ATTENDANCE', id: 9301 }),
    ],
  };
}

const invalid = () => fail(400, 'Parámetros de notificaciones inválidos.', 'NOTIFICATION_INVALID_REQUEST');

export const notificationRoutes: MockRoute[] = [
  {
    method: 'GET', pattern: '/v1/me/notifications', roles: ALL_ROLES,
    handler: ({ session, store, query }) => {
      const paging = pageParams(query);
      const unreadOnly = query.unreadOnly === undefined ? false : query.unreadOnly === 'true' ? true : query.unreadOnly === 'false' ? false : null;
      if (!paging || paging.page > MAX_PAGE || unreadOnly === null) return invalid();
      const items = [...store.notifications[session!.role]]
        .filter(n => !unreadOnly || n.readAt === null)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return ok(pageOf(items, paging.page, paging.size));
    },
  },
  {
    method: 'PATCH', pattern: '/v1/me/notifications/:id/read', roles: ALL_ROLES,
    handler: ({ session, store, params }) => {
      if (!UUID.test(params.id)) return invalid();
      const notification = store.notifications[session!.role].find(n => n.id === params.id);
      if (!notification) return fail(404, 'Notificación no disponible.', 'NOTIFICATION_NOT_FOUND');
      notification.readAt ??= store.now().toISOString();
      return ok(undefined, 204);
    },
  },
];

