/** Contrato de GET /api/v1/me/notifications y PATCH /api/v1/me/notifications/{id}/read (backend `docs/notifications.md`, RFC-026). */

/** Prioridades que emite el backend; una nueva llega como string y el adapter la trata como la más baja. */
export type NotificationPriorityApi = 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';

/** Recurso al que se refiere el aviso. Es solo una referencia: no concede acceso al recurso. */
export interface NotificationResourceApi {
  type: string;
  id: number;
}

export interface NotificationResponse {
  /** UUID. */
  id: string;
  /** Tipo del evento (ACTIVITY_PUBLISHED, ...); uno nuevo llega como string. */
  type: string;
  priority: NotificationPriorityApi | string;
  /** Texto redactado por el backend: la interfaz no lo compone. */
  title: string;
  body: string;
  /** Instant ISO-8601. */
  createdAt: string;
  /** Instant ISO-8601, o null si no se leyó. */
  readAt: string | null;
  resource: NotificationResourceApi | null;
}

export interface PagedNotificationsResponse {
  content: NotificationResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface NotificationsListParams {
  /** De 0 a 1 000 000. */
  page?: number;
  /** De 1 a 100 (20 por defecto en el backend). */
  size?: number;
  unreadOnly?: boolean;
}
