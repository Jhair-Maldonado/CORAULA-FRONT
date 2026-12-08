/**
 * Moderación de la mensajería para la Dirección (FRONT #188): del contrato de `/v1/management/messaging/*` al modelo de las vistas.
 * Funciones puras. Ningún campo visible expone ids, enums crudos ni fechas ISO (R8): fechas es-PE en America/Lima y estados traducidos.
 *
 * DECISION(#188, #199): la bandeja muestra quién reportó o escribió (nombre y rol), el alumno de la conversación, quién resolvió, el
 * motivo o detalle, el estado y la acción de leer la conversación. Los nombres vienen del backend (BACK #199); si faltan se usa el
 * texto «No disponible», nunca un id. Los listados no traen el contenido del mensaje: el texto solo se ve en la lectura supervisada.
 */
import { formatLimaDateTime } from '@/services/padres/guardianIncidentsService';
import { toThreadHeader, toThreadMessages, type MessageView, type ThreadHeader } from '@/adapters/messagingAdapter';
import type {
  ConversationMessageResponse, ConversationSummaryResponse, ForbiddenTermResponse, MessageReportResponse, MessagingAlertResponse,
  MessagingAlertTypeApi, ModerationRoleApi, ModerationStatusApi, PagedMessagingResponse,
} from '@/types/messagingApi';

export { REASON_MAX, TERM_MAX } from '@/types/messagingApi';

export const STATUS_LABELS: Record<ModerationStatusApi, string> = { OPEN: 'Abierto', RESOLVED: 'Resuelto' };
export const ALERT_TYPE_LABELS: Record<MessagingAlertTypeApi, string> = { BLOCKED_TERM: 'Término bloqueado', MESSAGE_REPORTED: 'Mensaje reportado' };

export const MODERATION_ROLE_LABELS: Record<ModerationRoleApi, string> = {
  ADMINISTRADOR: 'Administrador', DIRECTIVO: 'Directivo', DOCENTE: 'Docente', APODERADO: 'Apoderado', ESTUDIANTE: 'Estudiante',
};

/** Texto de un nombre ausente o vacío; nunca se sustituye por un id. */
export const UNAVAILABLE_LABEL = 'No disponible';
/** Alumno de una alerta sin conversación (bloqueo al crear una conversación nueva): no hay alumno que mostrar. */
export const NOT_APPLICABLE_LABEL = 'No aplica';
/** Aviso de una alerta de mensaje reportado sin reporte o mensaje (histórica): no se puede resolver. */
export const UNAVAILABLE_NOTICE = 'El mensaje reportado ya no está disponible.';

const nameOrFallback = (name: string | null | undefined): string => name?.trim() || UNAVAILABLE_LABEL;

/** «María Paz · Apoderado»; solo el nombre si falta el rol; «No disponible» si falta el nombre. */
function personLabel(name: string | null | undefined, role: ModerationRoleApi | null | undefined): string {
  const who = nameOrFallback(name);
  return role ? `${who} · ${MODERATION_ROLE_LABELS[role]}` : who;
}

/** Filtro de estado de las bandejas; «Abiertos» es el predeterminado (D5). */
export type ModerationFilter = 'OPEN' | 'RESOLVED' | 'ALL';

export const MODERATION_FILTERS: ReadonlyArray<{ value: ModerationFilter; label: string }> = [
  { value: 'OPEN', label: 'Abiertos' },
  { value: 'RESOLVED', label: 'Resueltos' },
  { value: 'ALL', label: 'Todos' },
];

/** Parámetro `status` del backend para un filtro; «Todos» no envía el parámetro. */
export const statusOfFilter = (filter: ModerationFilter): ModerationStatusApi | undefined => (filter === 'ALL' ? undefined : filter);

/** Acción de resolución de una fila abierta: qué recurso se resuelve y cómo se llama el botón. */
export interface ResolveAction {
  kind: 'report' | 'alert';
  /** Id del reporte o de la alerta a resolver. */
  targetId: number;
  label: string;
}

/** Texto «Resuelto por Dirección Escolar el 06/10/2026 10:05. Motivo: …» de una fila resuelta; null si sigue abierta. Sin nombre, omite «por …». */
function resolutionLabel(item: { status: ModerationStatusApi; resolutionReason: string | null; resolvedAt: string | null; resolvedByName?: string | null }): string | null {
  if (item.status !== 'RESOLVED') return null;
  const by = item.resolvedByName?.trim() ? ` por ${item.resolvedByName.trim()}` : '';
  const when = item.resolvedAt ? `Resuelto${by} el ${formatLimaDateTime(item.resolvedAt)}.` : `Resuelto${by}.`;
  return item.resolutionReason ? `${when} Motivo: ${item.resolutionReason}` : when;
}

/** Fila de la bandeja de reportes. */
export interface ReportRow {
  id: number;
  dateLabel: string;
  /** Quien reportó: nombre y rol. */
  reporterLabel: string;
  /** Alumno de la conversación. */
  studentLabel: string;
  /** Motivo escrito por quien reportó. */
  reason: string;
  statusLabel: string;
  resolved: boolean;
  resolutionLabel: string | null;
  /** Conversación a leer; el reporte siempre pertenece a una. */
  conversationId: number;
  /** Mensaje reportado, para resaltarlo en la lectura. */
  messageId: number;
  resolveAction: ResolveAction | null;
}

export function toReportRow(report: MessageReportResponse): ReportRow {
  return {
    id: report.id,
    dateLabel: formatLimaDateTime(report.createdAt),
    reporterLabel: personLabel(report.reporterName, report.reporterRole),
    studentLabel: nameOrFallback(report.studentName),
    reason: report.reason,
    statusLabel: STATUS_LABELS[report.status],
    resolved: report.status === 'RESOLVED',
    resolutionLabel: resolutionLabel(report),
    conversationId: report.conversationId,
    messageId: report.messageId,
    resolveAction: report.status === 'OPEN' ? { kind: 'report', targetId: report.id, label: 'Resolver reporte' } : null,
  };
}

/** Fila de la bandeja de alertas. */
export interface AlertRow {
  id: number;
  dateLabel: string;
  typeLabel: string;
  /** Resolver la alerta cierra también su reporte (mensaje reportado); false en término bloqueado. */
  closesReport: boolean;
  /** Quien intentó enviar (término bloqueado) o quien reportó (mensaje reportado): nombre y rol. */
  userLabel: string;
  /** Alumno de la conversación; «No aplica» si la alerta no tiene conversación. */
  studentLabel: string;
  /** Motivo del denunciante (mensaje reportado) o intento bloqueado con su término. */
  detail: string;
  statusLabel: string;
  resolved: boolean;
  resolutionLabel: string | null;
  /** Conversación a leer; null si el bloqueo ocurrió al crear una conversación nueva (no hay nada que supervisar). */
  conversationId: number | null;
  canSupervise: boolean;
  /** Mensaje reportado, solo en alertas de mensaje reportado. */
  messageId: number | null;
  resolveAction: ResolveAction | null;
  /** Aviso en lugar del botón cuando la alerta abierta no se puede resolver (huérfana); null en los demás casos. */
  unavailableNotice: string | null;
}

/** Alerta de mensaje reportado sin reporte o mensaje asociado: el backend responde siempre 409 ALERT_REPORT_NOT_AVAILABLE. */
const isOrphan = (alert: MessagingAlertResponse): boolean => alert.type === 'MESSAGE_REPORTED' && (alert.reportId === null || alert.messageId === null);

/**
 * DECISION(#199): revierte D2 de #188. Toda alerta abierta se resuelve con `POST .../alerts/{id}/resolve` («Resolver alerta»): el backend
 * cierra también el reporte abierto de una alerta MESSAGE_REPORTED. Excepción: una MESSAGE_REPORTED huérfana (sin reporte o mensaje) no
 * se puede cerrar (pendiente BACK), así que se oculta el botón y se avisa en la fila.
 */
function alertAction(alert: MessagingAlertResponse): ResolveAction | null {
  if (alert.status !== 'OPEN' || isOrphan(alert)) return null;
  return { kind: 'alert', targetId: alert.id, label: 'Resolver alerta' };
}

export function toAlertRow(alert: MessagingAlertResponse): AlertRow {
  return {
    id: alert.id,
    dateLabel: formatLimaDateTime(alert.createdAt),
    typeLabel: ALERT_TYPE_LABELS[alert.type],
    closesReport: alert.type === 'MESSAGE_REPORTED',
    userLabel: personLabel(alert.userName, alert.userRole),
    studentLabel: alert.conversationId === null ? NOT_APPLICABLE_LABEL : nameOrFallback(alert.studentName),
    detail: alert.detail,
    statusLabel: STATUS_LABELS[alert.status],
    resolved: alert.status === 'RESOLVED',
    resolutionLabel: resolutionLabel(alert),
    conversationId: alert.conversationId,
    canSupervise: alert.conversationId !== null,
    messageId: alert.messageId,
    resolveAction: alertAction(alert),
    unavailableNotice: alert.status === 'OPEN' && isOrphan(alert) ? UNAVAILABLE_NOTICE : null,
  };
}

/** Término de la lista. */
export interface TermRow {
  id: number;
  term: string;
  dateLabel: string;
}

export const toTermRows = (terms: readonly ForbiddenTermResponse[]): TermRow[] =>
  terms.map(term => ({ id: term.id, term: term.term, dateLabel: formatLimaDateTime(term.createdAt) }));

/** Página de filas con sus totales. */
export interface RowsPage<Row> {
  rows: Row[];
  page: number;
  totalPages: number;
  totalElements: number;
}

function toRowsPage<T, Row>(page: PagedMessagingResponse<T>, toRow: (item: T) => Row): RowsPage<Row> {
  return { rows: page.content.map(toRow), page: page.page, totalPages: page.totalPages, totalElements: page.totalElements };
}

export const toReportsPage = (page: PagedMessagingResponse<MessageReportResponse>): RowsPage<ReportRow> => toRowsPage(page, toReportRow);
export const toAlertsPage = (page: PagedMessagingResponse<MessagingAlertResponse>): RowsPage<AlertRow> => toRowsPage(page, toAlertRow);

/** Mensaje de la lectura supervisada: el reportado va marcado con texto además del color. */
export interface SupervisedMessageView extends MessageView {
  highlighted: boolean;
  /** Texto de la marca para lectores de pantalla y para quien no distingue el color; vacío si no está marcado. */
  highlightLabel: string;
}

export const REPORTED_MESSAGE_LABEL = 'Mensaje reportado';

/** Conversación leída en modo supervisión (solo lectura). */
export interface SupervisedThreadView {
  header: ThreadHeader;
  /** Orden ascendente (el más antiguo primero). */
  messages: SupervisedMessageView[];
  /** Había un mensaje por resaltar y no está entre los cargados: se avisa para poder cargar anteriores. */
  highlightMissing: boolean;
}

/**
 * Hilo supervisado: reutiliza el encabezado y las burbujas del chat (`toThreadHeader`, `toThreadMessages`). Ningún mensaje es «mío»
 * porque la Dirección no participa. `highlightMessageId` marca el mensaje reportado.
 */
export function toSupervisedThread(
  conversation: ConversationSummaryResponse, messages: readonly ConversationMessageResponse[], highlightMessageId: number | null,
): SupervisedThreadView {
  const views = toThreadMessages(messages, null).map((view): SupervisedMessageView => {
    const highlighted = highlightMessageId !== null && view.id === highlightMessageId;
    return { ...view, highlighted, highlightLabel: highlighted ? REPORTED_MESSAGE_LABEL : '' };
  });
  return {
    header: toThreadHeader(conversation),
    messages: views,
    highlightMissing: highlightMessageId !== null && !views.some(view => view.highlighted),
  };
}
