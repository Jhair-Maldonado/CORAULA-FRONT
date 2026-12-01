import type { NotificationResponse, PagedNotificationsResponse } from '@/types/notificationsApi';

const LIMA = 'America/Lima';
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Etiqueta usada cuando el tipo no está en el catálogo. */
export const UNKNOWN_TYPE_LABEL = 'Aviso';
export const NO_DATE_LABEL = 'Sin fecha';

/** Clave de icono: el componente la traduce a un icono; el adapter no conoce librerías de iconos. */
export type NotificationIconKey =
  | 'activity' | 'material' | 'attendance' | 'incident' | 'justification' | 'deadline' | 'report' | 'graduation' | 'warning' | 'security' | 'generic';

/** Tono visual, derivado de la prioridad; el componente lo traduce a tokens de `globals.css`. */
export type NotificationTone = 'low' | 'medium' | 'high' | 'emergency';

const TYPES: Readonly<Record<string, { label: string; icon: NotificationIconKey }>> = {
  ACTIVITY_PUBLISHED: { label: 'Actividad', icon: 'activity' },
  MATERIAL_PUBLISHED: { label: 'Material', icon: 'material' },
  ATTENDANCE_RECORDED: { label: 'Asistencia', icon: 'attendance' },
  INCIDENT_REGISTERED: { label: 'Incidencia', icon: 'incident' },
  JUSTIFICATION_DECIDED: { label: 'Justificación', icon: 'justification' },
  GRADE_DEADLINE_APPROACHING: { label: 'Plazo de notas', icon: 'deadline' },
  BIMESTER_REPORT_PUBLISHED: { label: 'Libreta', icon: 'report' },
  GRADUATION: { label: 'Egreso', icon: 'graduation' },
  EARLY_WARNING_DETECTED: { label: 'Alerta académica', icon: 'warning' },
  SECURITY_ALERT: { label: 'Seguridad', icon: 'security' },
};

const TONES: Readonly<Record<string, NotificationTone>> = { LOW: 'low', MEDIUM: 'medium', HIGH: 'high', EMERGENCY: 'emergency' };
/** Texto que acompaña al tono para no depender solo del color; LOW y MEDIUM no llevan etiqueta. */
const PRIORITY_LABELS: Readonly<Partial<Record<NotificationTone, string>>> = { high: 'Importante', emergency: 'Urgente' };

/** Notificación lista para mostrar: sin ids técnicos, sin enums y sin fechas ISO. */
export interface NotificationItem {
  /** Solo para la clave de React y para marcar como leída; nunca se muestra. */
  id: string;
  title: string;
  body: string;
  typeLabel: string;
  icon: NotificationIconKey;
  tone: NotificationTone;
  /** «Importante» o «Urgente»; null en prioridad baja o media. */
  priorityLabel: string | null;
  /** «Hace 5 min», «Hoy, 08:30 a. m.», «Ayer, 04:15 p. m.» o «12 may 2026, 10:00 a. m.». */
  dateLabel: string;
  /** Instant original, solo para el atributo `dateTime` de `<time>`; null si la fecha no es válida. */
  dateTime: string | null;
  read: boolean;
}

export interface NotificationsPageView {
  items: NotificationItem[];
  page: number;
  totalElements: number;
  totalPages: number;
}

const limaDay = (date: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: LIMA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const time = (date: Date): string => new Intl.DateTimeFormat('es-PE', { timeZone: LIMA, hour: '2-digit', minute: '2-digit', hour12: true }).format(date);

/** Fecha en America/Lima: relativa si es reciente y `es-PE` si no. `now` es inyectable para las pruebas. */
export function formatNotificationDate(instant: string | null | undefined, now: Date = new Date()): string {
  const date = instant ? new Date(instant) : null;
  if (!date || Number.isNaN(date.getTime())) return NO_DATE_LABEL;
  const elapsed = now.getTime() - date.getTime();
  if (elapsed >= 0 && elapsed < MINUTE_MS) return 'Hace un momento';
  if (elapsed >= 0 && elapsed < HOUR_MS) return `Hace ${Math.floor(elapsed / MINUTE_MS)} min`;
  const day = limaDay(date);
  if (day === limaDay(now)) return `Hoy, ${time(date)}`;
  if (day === limaDay(new Date(now.getTime() - 24 * HOUR_MS))) return `Ayer, ${time(date)}`;
  const dateLabel = new Intl.DateTimeFormat('es-PE', { timeZone: LIMA, day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  return `${dateLabel}, ${time(date)}`;
}

/** Convierte una notificación del backend en datos de pantalla. Tolera `readAt` y `resource` nulos, tipos y prioridades desconocidos. */
export function toNotificationItem(notification: NotificationResponse, now: Date = new Date()): NotificationItem {
  const known = Object.hasOwn(TYPES, notification.type) ? TYPES[notification.type] : null;
  const tone = Object.hasOwn(TONES, notification.priority) ? TONES[notification.priority] : 'low';
  const valid = !Number.isNaN(new Date(notification.createdAt ?? '').getTime());
  return {
    id: notification.id,
    title: notification.title ?? '',
    body: notification.body ?? '',
    typeLabel: known?.label ?? UNKNOWN_TYPE_LABEL,
    icon: known?.icon ?? 'generic',
    tone,
    priorityLabel: PRIORITY_LABELS[tone] ?? null,
    dateLabel: formatNotificationDate(notification.createdAt, now),
    dateTime: valid ? notification.createdAt : null,
    read: notification.readAt != null,
  };
}

export function toNotificationsPageView(page: PagedNotificationsResponse, now: Date = new Date()): NotificationsPageView {
  return {
    items: (page.content ?? []).map(notification => toNotificationItem(notification, now)),
    page: page.page ?? 0,
    totalElements: page.totalElements ?? 0,
    totalPages: page.totalPages ?? 0,
  };
}

/** Texto de la insignia: el número hasta 9 y «9+» desde 10; vacío si no hay pendientes. */
export function unreadBadge(count: number | null): string {
  if (!count || count < 1) return '';
  return count > 9 ? '9+' : String(count);
}
