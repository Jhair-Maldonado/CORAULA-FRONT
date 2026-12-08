import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import {
  invalidResponse, isObject, isPositiveId, isText, pagingOf, parseConversation, parseMessage, parsePage, requireId,
} from '@/services/messagingService';
import { ALERT_TYPES, MODERATION_ROLES, MODERATION_STATUSES, REASON_MAX, TERM_MAX } from '@/types/messagingApi';
import type {
  AlertsQuery, ForbiddenTermResponse, MessageReportResponse, MessagingAlertResponse, MessagingPageQuery, ModerationQuery,
  ModerationRoleApi, ModerationStatusApi, PagedMessagingResponse, SupervisedConversationResponse,
} from '@/types/messagingApi';

const BASE = '/v1/management/messaging';
export const MODERATION_PAGE_SIZE = 20;
/** Tamaño de página de la lectura supervisada (el backend usa 50 por defecto y 100 como máximo). */
export const SUPERVISION_PAGE_SIZE = 50;

/** ManagementMessagingController y MessagingExceptionHandler: cada code solo cuenta con su estado HTTP. Un 403 por rol nunca lleva code. */
export const MANAGEMENT_MESSAGING_STATUSES = {
  MESSAGING_VALIDATION_ERROR: [400],
  USER_CONTEXT_NOT_AVAILABLE: [403],
  FORBIDDEN_TERM_NOT_FOUND: [404],
  REPORT_NOT_FOUND: [404],
  ALERT_NOT_FOUND: [404],
  CONVERSATION_NOT_FOUND: [404],
  DUPLICATE_FORBIDDEN_TERM: [409],
  REPORT_ALREADY_RESOLVED: [409],
  ALERT_ALREADY_RESOLVED: [409],
  ALERT_REPORT_NOT_AVAILABLE: [409],
  MESSAGING_INTERNAL_ERROR: [500],
} as const satisfies Record<string, readonly number[]>;

export type ManagementMessagingErrorCode = keyof typeof MANAGEMENT_MESSAGING_STATUSES;

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class ManagementMessagingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManagementMessagingValidationError';
  }
}

const isNullableId = (value: unknown): value is number | null => value === null || isPositiveId(value);
const isNullableText = (value: unknown): value is string | null => value === null || isText(value);

/** Texto opcional de BACK #199: ausente, null o no-string se normaliza a null (no invalida la respuesta). */
const optionalText = (value: unknown): string | null => (isText(value) ? value : null);
/** Rol opcional de BACK #199: ausente, null o desconocido se normaliza a null. */
const optionalRole = (value: unknown): ModerationRoleApi | null => (MODERATION_ROLES.includes(value as never) ? (value as ModerationRoleApi) : null);

/** Motivo de resolución o de supervisión: recortado, de 1 a 500 caracteres. */
function cleanReason(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new ManagementMessagingValidationError('Indica el motivo.');
  if (text.length > REASON_MAX) throw new ManagementMessagingValidationError(`El motivo no puede superar los ${REASON_MAX} caracteres.`);
  return text;
}

function cleanId(value: unknown, what: string): number {
  try { return requireId(value, what); } catch { throw new ManagementMessagingValidationError(`${what} no es válido.`); }
}

function cleanPaging(query: MessagingPageQuery, defaultSize: number): { page: number; size: number } {
  try { return pagingOf({ page: query.page, size: query.size ?? defaultSize }); } catch { throw new ManagementMessagingValidationError('La paginación solicitada no es válida.'); }
}

/** Lista blanca de parámetros de una bandeja: `page`, `size` y, si se pidieron, `status` (y `type` en alertas). */
function cleanModerationParams(query: AlertsQuery, withType: boolean): { params: Record<string, string | number>; status?: ModerationStatusApi; type?: string } {
  const paging = cleanPaging(query, MODERATION_PAGE_SIZE);
  const params: Record<string, string | number> = { ...paging };
  if (query.status !== undefined) {
    if (!MODERATION_STATUSES.includes(query.status)) throw new ManagementMessagingValidationError('El estado elegido no es válido.');
    params.status = query.status;
  }
  if (withType && query.type !== undefined) {
    if (!ALERT_TYPES.includes(query.type)) throw new ManagementMessagingValidationError('El tipo elegido no es válido.');
    params.type = query.type;
  }
  return { params, status: query.status, type: withType ? query.type : undefined };
}

/** Un reporte resuelto trae quién, por qué y cuándo; uno abierto trae los tres en null. */
function resolutionIsCoherent(status: unknown, by: unknown, reason: unknown, at: unknown): boolean {
  const open = by === null && reason === null && at === null;
  const closed = isPositiveId(by) && isText(reason) && isText(at);
  return status === 'OPEN' ? open : closed;
}

function parseReport(value: unknown): MessageReportResponse {
  if (!isObject(value) || !isPositiveId(value.id) || !isPositiveId(value.messageId) || !isPositiveId(value.conversationId)
    || !isPositiveId(value.reportedByUserId) || !isText(value.reason) || !MODERATION_STATUSES.includes(value.status as never) || !isText(value.createdAt)
    || !isNullableId(value.resolvedByUserId) || !isNullableText(value.resolutionReason) || !isNullableText(value.resolvedAt)
    || !resolutionIsCoherent(value.status, value.resolvedByUserId, value.resolutionReason, value.resolvedAt)) return invalidResponse();
  return {
    id: value.id, messageId: value.messageId, conversationId: value.conversationId, reportedByUserId: value.reportedByUserId, reason: value.reason,
    status: value.status as ModerationStatusApi, createdAt: value.createdAt, resolvedByUserId: value.resolvedByUserId as number | null,
    resolutionReason: value.resolutionReason as string | null, resolvedAt: value.resolvedAt as string | null,
    reporterName: optionalText(value.reporterName), reporterRole: optionalRole(value.reporterRole),
    resolvedByName: optionalText(value.resolvedByName), studentName: optionalText(value.studentName),
  };
}

function parseAlert(value: unknown): MessagingAlertResponse {
  if (!isObject(value) || !isPositiveId(value.id) || !ALERT_TYPES.includes(value.type as never) || !isNullableId(value.conversationId)
    || !isNullableId(value.messageId) || !isNullableId(value.reportId) || !isPositiveId(value.userId) || !isText(value.detail)
    || !MODERATION_STATUSES.includes(value.status as never) || !isText(value.createdAt)
    || !isNullableId(value.resolvedByUserId) || !isNullableText(value.resolutionReason) || !isNullableText(value.resolvedAt)
    || !resolutionIsCoherent(value.status, value.resolvedByUserId, value.resolutionReason, value.resolvedAt)) return invalidResponse();
  // Una alerta de mensaje reportado puede quedar huérfana (V44: reporte_id y mensaje_id pasan a null con ON DELETE SET NULL tras la retención; conversacion_id es CASCADE): se tolera sin reporte ni mensaje y, por defensa, sin conversación.
  // Una de término bloqueado nunca trae reporte ni mensaje.
  if (value.type === 'BLOCKED_TERM' && (value.reportId !== null || value.messageId !== null)) return invalidResponse();
  return {
    id: value.id, type: value.type as MessagingAlertResponse['type'], conversationId: value.conversationId as number | null, messageId: value.messageId as number | null,
    reportId: value.reportId as number | null, userId: value.userId, detail: value.detail, status: value.status as ModerationStatusApi, createdAt: value.createdAt,
    resolvedByUserId: value.resolvedByUserId as number | null, resolutionReason: value.resolutionReason as string | null, resolvedAt: value.resolvedAt as string | null,
    userName: optionalText(value.userName), userRole: optionalRole(value.userRole),
    resolvedByName: optionalText(value.resolvedByName), studentName: optionalText(value.studentName),
  };
}

function parseTerm(value: unknown): ForbiddenTermResponse {
  if (!isObject(value) || !isPositiveId(value.id) || !isText(value.term) || !isText(value.normalizedTerm) || typeof value.active !== 'boolean'
    || !isPositiveId(value.createdByUserId) || !isText(value.createdAt)) return invalidResponse();
  return { id: value.id, term: value.term, normalizedTerm: value.normalizedTerm, active: value.active, createdByUserId: value.createdByUserId, createdAt: value.createdAt };
}

const hasUniqueIds = (items: ReadonlyArray<{ id: number }>) => new Set(items.map(item => item.id)).size === items.length;

/** Verifica una página de reportes o alertas: coherencia de página, filtro aplicado e ids únicos. */
function parseModerationPage<T extends { id: number; status: ModerationStatusApi }>(
  data: unknown, paging: { page: number; size: number }, status: ModerationStatusApi | undefined, parse: (item: unknown) => T,
): PagedMessagingResponse<T> {
  const page = parsePage(data, paging, parse);
  if (!hasUniqueIds(page.content) || (status && page.content.some(item => item.status !== status))) return invalidResponse();
  return page;
}

/**
 * Moderación de la mensajería para la Dirección (solo ADMINISTRADOR; FRONT #188). La autorización real es del backend; la interfaz
 * oculta lo que no corresponde con `useCan('messagingModeration.*')`, `useCan('messagingTerm.manage')` y `useCan('conversation.supervise')`.
 * Todos los métodos aceptan un `AbortSignal`. Los argumentos se validan sin red.
 */
export const managementMessagingService = {
  /** Términos filtrados, por id ascendente y sin paginar (`GET /v1/management/messaging/terms`). */
  async listTerms(signal?: AbortSignal): Promise<ForbiddenTermResponse[]> {
    const response = await httpClient.get<unknown>(`${BASE}/terms`, { signal });
    if (!Array.isArray(response.data)) return invalidResponse();
    const terms = response.data.map(parseTerm);
    if (!hasUniqueIds(terms)) return invalidResponse();
    return terms;
  },

  /**
   * Agrega un término (`POST /v1/management/messaging/terms`, 201). 409 DUPLICATE_FORBIDDEN_TERM si ya existe en su forma normalizada.
   * @throws ManagementMessagingValidationError si el término queda vacío o supera 100 caracteres (sin llamar al servidor).
   */
  async addTerm(term: string, signal?: AbortSignal): Promise<ForbiddenTermResponse> {
    const text = typeof term === 'string' ? term.trim() : '';
    if (!text) throw new ManagementMessagingValidationError('Escribe el término.');
    if (!/[\p{L}\p{N}]/u.test(text)) throw new ManagementMessagingValidationError('El término debe tener al menos una letra o número.');
    if (text.length > TERM_MAX) throw new ManagementMessagingValidationError(`El término no puede superar los ${TERM_MAX} caracteres.`);
    const response = await httpClient.post<unknown>(`${BASE}/terms`, { term: text }, { signal });
    return parseTerm(response.data);
  },

  /** Elimina un término (`DELETE /v1/management/messaging/terms/{id}`, 204 sin cuerpo; borrado físico). */
  async deleteTerm(id: number, signal?: AbortSignal): Promise<void> {
    const safeId = cleanId(id, 'El término');
    await httpClient.delete(`${BASE}/terms/${safeId}`, { signal });
  },

  /**
   * Reportes de mensajes, del más reciente al más antiguo (`GET /v1/management/messaging/reports`).
   * @throws ManagementMessagingValidationError si `status` o la paginación no cumplen el contrato.
   */
  async listReports(query: ModerationQuery = {}, signal?: AbortSignal): Promise<PagedMessagingResponse<MessageReportResponse>> {
    const { params, status } = cleanModerationParams(query, false);
    const response = await httpClient.get<unknown>(`${BASE}/reports`, { params, signal });
    return parseModerationPage(response.data, { page: params.page as number, size: params.size as number }, status, parseReport);
  },

  /**
   * Resuelve un reporte con un motivo (`POST .../reports/{id}/resolve`); el backend cierra también las alertas abiertas vinculadas.
   * 409 REPORT_ALREADY_RESOLVED si ya estaba resuelto.
   */
  async resolveReport(id: number, reason: string, signal?: AbortSignal): Promise<MessageReportResponse> {
    const safeId = cleanId(id, 'El reporte');
    const body = { reason: cleanReason(reason) };
    const response = await httpClient.post<unknown>(`${BASE}/reports/${safeId}/resolve`, body, { signal });
    const report = parseReport(response.data);
    if (report.id !== safeId || report.status !== 'RESOLVED') return invalidResponse();
    return report;
  },

  /**
   * Alertas de mensajería, de la más reciente a la más antigua (`GET /v1/management/messaging/alerts`).
   * @throws ManagementMessagingValidationError si `status`, `type` o la paginación no cumplen el contrato.
   */
  async listAlerts(query: AlertsQuery = {}, signal?: AbortSignal): Promise<PagedMessagingResponse<MessagingAlertResponse>> {
    const { params, status, type } = cleanModerationParams(query, true);
    const response = await httpClient.get<unknown>(`${BASE}/alerts`, { params, signal });
    const page = parseModerationPage(response.data, { page: params.page as number, size: params.size as number }, status, parseAlert);
    if (type && page.content.some(item => item.type !== type)) return invalidResponse();
    return page;
  },

  /**
   * Resuelve una alerta con un motivo (`POST .../alerts/{id}/resolve`). DECISION(#199): en una alerta MESSAGE_REPORTED cierra también su
   * reporte abierto (misma transacción); BLOCKED_TERM no toca reportes. 409 ALERT_ALREADY_RESOLVED o
   * ALERT_REPORT_NOT_AVAILABLE (alerta sin reporte o mensaje asociado: queda abierta).
   */
  async resolveAlert(id: number, reason: string, signal?: AbortSignal): Promise<MessagingAlertResponse> {
    const safeId = cleanId(id, 'La alerta');
    const body = { reason: cleanReason(reason) };
    const response = await httpClient.post<unknown>(`${BASE}/alerts/${safeId}/resolve`, body, { signal });
    const alert = parseAlert(response.data);
    if (alert.id !== safeId || alert.status !== 'RESOLVED') return invalidResponse();
    return alert;
  },

  /**
   * Lectura supervisada de una conversación (`POST .../conversations/{id}/supervise?page&size`). El motivo es obligatorio.
   * SECURITY: cada llamada, y por tanto cada página, registra una auditoría CONVERSATION_SUPERVISED con el motivo; no es idempotente
   * y no debe repetirse en segundo plano. Los mensajes llegan del más reciente al más antiguo.
   * @throws ManagementMessagingValidationError si el id, el motivo o la paginación no cumplen el contrato (sin llamar al servidor).
   */
  async supervise(conversationId: number, reason: string, query: MessagingPageQuery = {}, signal?: AbortSignal): Promise<SupervisedConversationResponse> {
    const safeId = cleanId(conversationId, 'La conversación');
    const body = { reason: cleanReason(reason) };
    const paging = cleanPaging(query, SUPERVISION_PAGE_SIZE);
    const response = await httpClient.post<unknown>(`${BASE}/conversations/${safeId}/supervise`, body, { params: paging, signal });
    const data = response.data;
    if (!isObject(data)) return invalidResponse();
    const conversation = parseConversation(data.conversation, safeId);
    const messages = parsePage(data.messages, paging, parseMessage);
    if (messages.content.some(message => message.conversationId !== conversation.id) || !hasUniqueIds(messages.content)) return invalidResponse();
    return { conversation, messages };
  },
};

/** Estado HTTP de un error con respuesta; vacío si no es un error HTTP. */
export function managementMessagingHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Código del contrato de moderación que acompaña al error, o null. */
export function managementMessagingErrorCode(error: unknown): ManagementMessagingErrorCode | null {
  return contractErrorCode(error, MANAGEMENT_MESSAGING_STATUSES);
}

export type ManagementMessagingAction =
  | 'listReports' | 'listAlerts' | 'listTerms' | 'addTerm' | 'deleteTerm' | 'resolveReport' | 'resolveAlert' | 'supervise';

const FALLBACKS: Record<ManagementMessagingAction, string> = {
  listReports: 'No se pudieron cargar los reportes. Intenta nuevamente.',
  listAlerts: 'No se pudieron cargar las alertas. Intenta nuevamente.',
  listTerms: 'No se pudieron cargar los términos. Intenta nuevamente.',
  addTerm: 'No se pudo agregar el término. Intenta nuevamente.',
  deleteTerm: 'No se pudo eliminar el término. Intenta nuevamente.',
  resolveReport: 'No se pudo resolver el reporte. Intenta nuevamente.',
  resolveAlert: 'No se pudo resolver la alerta. Intenta nuevamente.',
  supervise: 'No se pudo abrir la conversación. Intenta nuevamente.',
};

const CODE_MESSAGES: Partial<Record<ManagementMessagingErrorCode, string>> = {
  MESSAGING_VALIDATION_ERROR: 'Revisa los datos e intenta nuevamente.',
  USER_CONTEXT_NOT_AVAILABLE: FORBIDDEN_ACTION_MESSAGE,
  DUPLICATE_FORBIDDEN_TERM: 'Ese término ya está en la lista.',
  FORBIDDEN_TERM_NOT_FOUND: 'El término ya no existe.',
  REPORT_NOT_FOUND: 'El reporte ya no está disponible.',
  ALERT_NOT_FOUND: 'La alerta ya no está disponible.',
  CONVERSATION_NOT_FOUND: 'La conversación ya no está disponible.',
  REPORT_ALREADY_RESOLVED: 'El reporte ya fue resuelto. La lista se está actualizando.',
  ALERT_ALREADY_RESOLVED: 'La alerta ya fue resuelta. La lista se está actualizando.',
  ALERT_REPORT_NOT_AVAILABLE: 'El mensaje reportado ya no está disponible, por lo que esta alerta no se puede resolver. La lista se está actualizando.',
};

/** Mensaje en español para el usuario. Nunca usa el `message` del backend; un 409 sin `code` conocido es genérico. */
export function managementMessagingErrorMessage(error: unknown, action: ManagementMessagingAction): string {
  if (error instanceof ManagementMessagingValidationError) return error.message;
  const fallback = FALLBACKS[action];
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  const code = managementMessagingErrorCode(error);
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code]!;
  switch (error.response.status) {
    case 400: return CODE_MESSAGES.MESSAGING_VALIDATION_ERROR!;
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return FORBIDDEN_ACTION_MESSAGE;
    default: return fallback;
  }
}
