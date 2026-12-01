import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import type { NotificationsListParams, PagedNotificationsResponse } from '@/types/notificationsApi';

const BASE = '/v1/me/notifications';
export const NOTIFICATIONS_PAGE_SIZE = 20;
export const NOTIFICATIONS_MAX_PAGE = 1_000_000;
const MAX_SIZE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** NotificationExceptionHandler del backend: cada code solo cuenta con su estado HTTP. 401 y 403 nunca llevan code. */
const NOTIFICATION_CONTRACT_STATUSES = {
  NOTIFICATION_NOT_FOUND: [404],
  NOTIFICATION_INVALID_REQUEST: [400],
} as const satisfies Record<string, readonly number[]>;

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class NotificationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotificationValidationError';
  }
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

/**
 * Bandeja de notificaciones del usuario autenticado (los cinco roles). El backend resuelve el usuario desde el JWT:
 * ningún método recibe un identificador de usuario. La interfaz decide con `useCan('notifications.inbox')`.
 */
export const notificationsService = {
  /**
   * GET /v1/me/notifications: de la más reciente a la más antigua. Valida sin red `page` (0 a 1 000 000) y `size` (1 a 100)
   * y envía siempre `unreadOnly`.
   * @throws NotificationValidationError si la paginación no es válida.
   */
  async list(params: NotificationsListParams = {}, signal?: AbortSignal): Promise<PagedNotificationsResponse> {
    const page = params.page ?? 0;
    const size = params.size ?? NOTIFICATIONS_PAGE_SIZE;
    if (!isInt(page, 0, NOTIFICATIONS_MAX_PAGE) || !isInt(size, 1, MAX_SIZE)) {
      throw new NotificationValidationError('La paginación solicitada no es válida.');
    }
    const response = await httpClient.get<PagedNotificationsResponse>(BASE, { params: { page, size, unreadOnly: params.unreadOnly === true }, signal });
    return response.data;
  },

  /**
   * Cantidad de notificaciones sin leer. El backend no tiene un endpoint de contador: se pide una página de un elemento con
   * `unreadOnly=true` y se lee `totalElements`.
   */
  async unreadCount(signal?: AbortSignal): Promise<number> {
    const page = await notificationsService.list({ page: 0, size: 1, unreadOnly: true }, signal);
    return isInt(page?.totalElements, 0, Number.MAX_SAFE_INTEGER) ? page.totalElements : 0;
  },

  /**
   * PATCH /v1/me/notifications/{id}/read (204, idempotente). Valida que el id sea un UUID antes de armar la ruta.
   * @throws NotificationValidationError si el id no es un UUID.
   */
  async markRead(id: string, signal?: AbortSignal): Promise<void> {
    if (typeof id !== 'string' || !UUID.test(id)) throw new NotificationValidationError('La notificación no es válida.');
    await httpClient.patch(`${BASE}/${id}/read`, undefined, { signal });
  },
};

/** Estado HTTP de un error con respuesta; vacío si no es un error HTTP. */
export function notificationHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** 404 NOTIFICATION_NOT_FOUND: la notificación es ajena o ya no existe, así que se retira de la lista. */
export function isNotificationGone(error: unknown): boolean {
  return contractErrorCode(error, NOTIFICATION_CONTRACT_STATUSES) === 'NOTIFICATION_NOT_FOUND';
}

export const NOTIFICATION_GONE_MESSAGE = 'La notificación ya no está disponible.';

/** Mensaje en español para el usuario. Nunca usa el `message` del backend. */
export function notificationErrorMessage(error: unknown, action: 'list' | 'markRead' = 'list'): string {
  if (error instanceof NotificationValidationError) return error.message;
  const fallback = action === 'list' ? 'No se pudieron cargar las notificaciones. Intenta nuevamente.' : 'No se pudo marcar la notificación como leída. Intenta nuevamente.';
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  if (isNotificationGone(error)) return NOTIFICATION_GONE_MESSAGE;
  switch (error.response.status) {
    case 400: return 'La consulta de notificaciones no es válida.';
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return 'No tienes permiso para ver tus notificaciones.';
    default: return fallback;
  }
}
