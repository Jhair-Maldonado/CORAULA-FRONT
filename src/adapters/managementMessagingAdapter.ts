/**
 * Moderación de la mensajería para la Dirección (FRONT #188): del contrato de `/v1/management/messaging/*` al modelo de las vistas.
 * Funciones puras. Ningún campo visible expone ids, enums crudos ni fechas ISO (R8): fechas es-PE en America/Lima y estados traducidos.
 *
 * DECISION(#188): la bandeja muestra lo mínimo que el backend entrega (fecha, motivo o detalle, estado, tipo y la acción de leer la
 * conversación); no muestra quién reportó ni quién escribió, porque las vistas solo traen ids de usuario. Nombres, extracto del mensaje y
 * asunto o alumno quedan como pendiente del backend (ver `docs/modulos/admin-mensajeria.md`).
 */
import { formatLimaDateTime } from '@/services/padres/guardianIncidentsService';
import { toThreadHeader, toThreadMessages, type MessageView, type ThreadHeader } from '@/adapters/messagingAdapter';
import type {
  ConversationMessageResponse, ConversationSummaryResponse, ForbiddenTermResponse, MessageReportResponse, MessagingAlertResponse,
  MessagingAlertTypeApi, ModerationStatusApi, PagedMessagingResponse,
} from '@/types/messagingApi';

export { REASON_MAX, TERM_MAX } from '@/types/messagingApi';

export const STATUS_LABELS: Record<ModerationStatusApi, string> = { OPEN: 'Abierto', RESOLVED: 'Resuelto' };
export const ALERT_TYPE_LABELS: Record<MessagingAlertTypeApi, string> = { BLOCKED_TERM: 'Término bloqueado', MESSAGE_REPORTED: 'Mensaje reportado' };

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

/** Texto «Resuelto el 06/10/2026 10:05. Motivo: …» de una fila resuelta; null si sigue abierta. */
function resolutionLabel(item: { status: ModerationStatusApi; resolutionReason: string | null; resolvedAt: string | null }): string | null {
  if (item.status !== 'RESOLVED') return null;
  const when = item.resolvedAt ? `Resuelto el ${formatLimaDateTime(item.resolvedAt)}.` : 'Resuelto.';
  return item.resolutionReason ? `${when} Motivo: ${item.resolutionReason}` : when;
}

/** Fila de la bandeja de reportes. */
export interface ReportRow {
  id: number;
  dateLabel: string;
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
}

/**
 * DECISION(#188, D2): en una alerta de mensaje reportado la acción es «Resolver reporte» (cierra el reporte y, con él, la alerta);
 * «Resolver alerta» aplica al término bloqueado y a una alerta de mensaje reportado sin reporte (huérfana) que siga abierta.
 */
function alertAction(alert: MessagingAlertResponse): ResolveAction | null {
  if (alert.status !== 'OPEN') return null;
  if (alert.type === 'MESSAGE_REPORTED' && alert.reportId !== null) return { kind: 'report', targetId: alert.reportId, label: 'Resolver reporte' };
  return { kind: 'alert', targetId: alert.id, label: 'Resolver alerta' };
}

export function toAlertRow(alert: MessagingAlertResponse): AlertRow {
  return {
    id: alert.id,
    dateLabel: formatLimaDateTime(alert.createdAt),
    typeLabel: ALERT_TYPE_LABELS[alert.type],
    detail: alert.detail,
    statusLabel: STATUS_LABELS[alert.status],
    resolved: alert.status === 'RESOLVED',
    resolutionLabel: resolutionLabel(alert),
    conversationId: alert.conversationId,
    canSupervise: alert.conversationId !== null,
    messageId: alert.messageId,
    resolveAction: alertAction(alert),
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
