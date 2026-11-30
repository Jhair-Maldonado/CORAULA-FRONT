import { localDayISO } from '@/lib/localDay';
import type {
  PagedSecurityAlertsResponse,
  SecurityAlertResponse,
  SecurityAlertsListParams,
  SecurityAlertStateApi,
  SecurityAlertTypeApi,
} from '@/types/securityAlertsApi';

/** Etiquetas en español de cada tipo; basadas en las descripciones del backend (SecurityAlertsService). */
export const ALERT_TYPE_LABELS: Readonly<Record<SecurityAlertTypeApi, string>> = {
  DIFFERENT_ACTIVE_SESSION: 'Sesión desde otro dispositivo o red',
  NEW_DEVICE: 'Dispositivo nuevo',
  OUTSIDE_SCHOOL_HOURS: 'Inicio de sesión fuera del horario escolar',
  ACCOUNT_LOCKED: 'Cuenta bloqueada temporalmente',
  MASS_GRADES: 'Cambios masivos de notas',
  MASS_ATTENDANCE: 'Cambios masivos de asistencia',
  MASS_ACCOUNTS: 'Cambios masivos de cuentas',
};

/** Explicación de las alertas de tipo regla (evidencia `{ rule }`). */
const RULE_TEXT: Readonly<Partial<Record<string, string>>> = {
  DIFFERENT_ACTIVE_SESSION: 'Se inició otra sesión desde un dispositivo o una red diferente.',
  NEW_DEVICE: 'Se inició sesión desde un dispositivo nuevo.',
  OUTSIDE_SCHOOL_HOURS: 'Se inició sesión fuera del horario escolar.',
  ACCOUNT_LOCKED: 'La cuenta fue bloqueada temporalmente por intentos fallidos.',
};

export const UNKNOWN_TYPE_LABEL = 'Otro tipo de alerta';
export const NO_DATA = '—';

export const ALERT_STATE_LABELS: Readonly<Record<SecurityAlertStateApi, string>> = {
  OPEN: 'Abierta',
  REVIEWED: 'Revisada',
  DISMISSED: 'Descartada',
};

export const ALERT_TYPE_OPTIONS = (Object.keys(ALERT_TYPE_LABELS) as SecurityAlertTypeApi[]).map(value => ({ value, label: ALERT_TYPE_LABELS[value] }));
export const ALERT_STATE_OPTIONS = (Object.keys(ALERT_STATE_LABELS) as SecurityAlertStateApi[]).map(value => ({ value, label: ALERT_STATE_LABELS[value] }));

/** Alerta lista para mostrar: sin enums, sin ISO y sin nulos. */
export interface SecurityAlertView {
  id: number;
  /** Instant original, solo para el atributo `dateTime` de `<time>`. */
  createdAtIso: string | null;
  createdAtLabel: string;
  userLabel: string;
  typeLabel: string;
  evidenceLabel: string;
  stateLabel: string;
  isOpen: boolean;
  /** «Revisada por Usuario #N», solo si ya fue revisada. */
  reviewedByLabel: string | null;
  reviewedAtLabel: string | null;
  /** Texto libre del revisor: se muestra siempre como texto, nunca como HTML. */
  reviewReason: string | null;
}

export interface SecurityAlertsPageView {
  items: SecurityAlertView[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return NO_DATA;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? NO_DATA : date.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

// DECISION(#186): `SecurityAlertResponse` no expone nombres, así que se sigue el patrón de Auditoría («Usuario #id»). Queda pendiente
// un issue de backend (sin número aún) para exponer el nombre.
const userLabel = (id: number | null | undefined): string => (typeof id === 'number' ? `Usuario #${id}` : 'Sistema');
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Evidencia legible: «21 cambios en 10 min (umbral 20)» o la explicación de la regla; «—» si no hay nada que mostrar. */
export function evidenceLabel(evidence: Record<string, unknown> | null | undefined): string {
  if (!evidence || typeof evidence !== 'object') return NO_DATA;
  const { count, threshold, windowMinutes, rule } = evidence;
  if (isCount(count)) {
    const parts = [`${count} ${count === 1 ? 'cambio' : 'cambios'}`];
    if (isCount(windowMinutes)) parts.push(`en ${windowMinutes} min`);
    return isCount(threshold) ? `${parts.join(' ')} (umbral ${threshold})` : parts.join(' ');
  }
  return typeof rule === 'string' ? RULE_TEXT[rule] ?? NO_DATA : NO_DATA;
}

/** Convierte una alerta del backend en datos de pantalla. Tolera campos nulos, estados y tipos desconocidos. */
export function toSecurityAlertView(alert: SecurityAlertResponse): SecurityAlertView {
  const state = alert.state as SecurityAlertStateApi;
  const known = Object.hasOwn(ALERT_STATE_LABELS, state);
  const reviewed = known && state !== 'OPEN';
  return {
    id: alert.id,
    createdAtIso: alert.createdAt ?? null,
    createdAtLabel: dateLabel(alert.createdAt),
    userLabel: userLabel(alert.userId),
    typeLabel: Object.hasOwn(ALERT_TYPE_LABELS, alert.type) ? ALERT_TYPE_LABELS[alert.type as SecurityAlertTypeApi] : UNKNOWN_TYPE_LABEL,
    evidenceLabel: evidenceLabel(alert.evidence),
    stateLabel: known ? ALERT_STATE_LABELS[state] : NO_DATA,
    isOpen: state === 'OPEN',
    reviewedByLabel: reviewed ? `Revisada por ${userLabel(alert.reviewedBy)}` : null,
    reviewedAtLabel: reviewed && alert.reviewedAt ? dateLabel(alert.reviewedAt) : null,
    reviewReason: reviewed && alert.reviewReason ? alert.reviewReason : null,
  };
}

export function toSecurityAlertsPageView(page: PagedSecurityAlertsResponse): SecurityAlertsPageView {
  return {
    items: (page.content ?? []).map(toSecurityAlertView),
    page: page.page ?? 0,
    size: page.size ?? 20,
    totalElements: page.totalElements ?? 0,
    totalPages: page.totalPages ?? 0,
  };
}

/** Filtros tal como los edita el usuario (texto de los campos). */
export interface SecurityAlertFilters {
  state: string;
  type: string;
  userId: string;
  /** Día local `YYYY-MM-DD`. */
  from: string;
  /** Día local `YYYY-MM-DD`, incluido completo. */
  to: string;
}

export const EMPTY_ALERT_FILTERS: SecurityAlertFilters = { state: '', type: '', userId: '', from: '', to: '' };

const USER_ID_PATTERN = /^[1-9]\d{0,14}$/;

/** Mensaje si los filtros no son válidos, o null. */
export function filterError(filters: SecurityAlertFilters): string | null {
  if (filters.userId.trim() && !USER_ID_PATTERN.test(filters.userId.trim())) return 'El ID de usuario debe ser un número entero positivo.';
  if (filters.from && filters.to && filters.to < filters.from) return 'La fecha «Hasta» no puede ser anterior a «Desde».';
  return null;
}

/** Parámetros de consulta: días locales a Instant (hasta = medianoche local del día siguiente, exclusivo). */
export function toListParams(filters: SecurityAlertFilters, page: number, size: number): SecurityAlertsListParams {
  const params: SecurityAlertsListParams = { page, size };
  if (Object.hasOwn(ALERT_STATE_LABELS, filters.state)) params.state = filters.state as SecurityAlertStateApi;
  if (Object.hasOwn(ALERT_TYPE_LABELS, filters.type)) params.type = filters.type as SecurityAlertTypeApi;
  if (USER_ID_PATTERN.test(filters.userId.trim())) params.userId = Number(filters.userId.trim());
  const from = localDayISO(filters.from);
  const to = localDayISO(filters.to, true);
  if (from) params.from = from;
  if (to) params.to = to;
  return params;
}
