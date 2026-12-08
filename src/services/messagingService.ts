import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import {
  CONTENT_MAX, MESSAGING_ROLES, PAGE_SIZE_MAX, REASON_MAX, SUBJECT_MAX,
} from '@/types/messagingApi';
import type {
  ConversationMessageResponse, ConversationParticipantResponse, ConversationSummaryResponse, CreateConversationRequest,
  GuardianStudentTeacherResponse, MessageReportResponse, MessagingPageQuery, PagedMessagingResponse,
} from '@/types/messagingApi';

const BASE = '/v1/me/conversations';
const TEACHERS_BASE = '/v1/guardian/students';
export const MESSAGING_PAGE_SIZE = 20;
const MAX_PAGE = 1_000_000;

/** MessagingExceptionHandler del backend: cada code solo cuenta con su estado HTTP. 401 y 403 de rol nunca llevan code. */
const MESSAGING_CONTRACT_STATUSES = {
  MESSAGING_VALIDATION_ERROR: [400],
  CONVERSATION_CREATION_FORBIDDEN: [403],
  TEACHER_NOT_ASSIGNED_TO_SECTION: [403],
  GUARDIAN_NOT_PRIMARY_FOR_STUDENT: [403],
  TEACHER_CONTEXT_NOT_AVAILABLE: [403],
  GUARDIAN_CONTEXT_NOT_AVAILABLE: [403],
  USER_CONTEXT_NOT_AVAILABLE: [403],
  CONVERSATION_ACCESS_DENIED: [403],
  CONVERSATION_NOT_FOUND: [404],
  MESSAGE_NOT_FOUND: [404],
  STUDENT_ENROLLMENT_NOT_AVAILABLE: [404],
  TEACHER_NOT_AVAILABLE: [404],
  MESSAGING_OUTSIDE_HOURS: [409],
  PRIMARY_GUARDIAN_UNAVAILABLE: [409],
  STUDENT_ACCOUNT_UNAVAILABLE: [409],
  TEACHER_ACCOUNT_UNAVAILABLE: [409],
  MESSAGE_BLOCKED_BY_FILTER: [422],
  MESSAGING_INTERNAL_ERROR: [500],
} as const satisfies Record<string, readonly number[]>;

export type MessagingErrorCode = keyof typeof MESSAGING_CONTRACT_STATUSES;

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class MessagingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MessagingValidationError';
  }
}

/** Respuesta con forma distinta a la del contrato: se trata como un fallo genérico de la acción. */
export function invalidResponse(): never {
  throw new Error('La respuesta de mensajería no pudo verificarse.');
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
export const isPositiveId = (value: unknown): value is number => isInt(value, 1, Number.MAX_SAFE_INTEGER);
export const isText = (value: unknown): value is string => typeof value === 'string';
export const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function pagingOf(query: MessagingPageQuery): { page: number; size: number } {
  const page = query.page ?? 0;
  const size = query.size ?? MESSAGING_PAGE_SIZE;
  if (!isInt(page, 0, MAX_PAGE) || !isInt(size, 1, PAGE_SIZE_MAX)) throw new MessagingValidationError('La paginación solicitada no es válida.');
  return { page, size };
}

export function requireId(value: unknown, what: string): number {
  if (!isPositiveId(value)) throw new MessagingValidationError(`${what} no es válido.`);
  return value;
}

function parseParticipant(value: unknown): ConversationParticipantResponse {
  if (!isObject(value) || !isPositiveId(value.userId) || !MESSAGING_ROLES.includes(value.role as never) || !isText(value.fullName) || !isText(value.joinedAt)) {
    return invalidResponse();
  }
  return { userId: value.userId, role: value.role as ConversationParticipantResponse['role'], fullName: value.fullName, joinedAt: value.joinedAt };
}

/** Verifica la forma de una conversación; `expectedId` exige que sea la pedida. */
export function parseConversation(value: unknown, expectedId?: number): ConversationSummaryResponse {
  if (!isObject(value) || !isPositiveId(value.id) || (expectedId !== undefined && value.id !== expectedId)
    || !(value.subject === null || isText(value.subject)) || !isPositiveId(value.studentId) || !isText(value.studentName)
    || !isPositiveId(value.sectionId) || !isText(value.createdAt) || !(value.lastMessageAt === null || isText(value.lastMessageAt))
    || !Array.isArray(value.participants)) return invalidResponse();
  return {
    id: value.id, subject: value.subject, studentId: value.studentId, studentName: value.studentName, sectionId: value.sectionId,
    createdAt: value.createdAt, lastMessageAt: value.lastMessageAt, participants: value.participants.map(parseParticipant),
  };
}

/**
 * Verifica la forma de un mensaje.
 * SECURITY: `reportedOpen` del backend actual NO se lee ni se exige: es true cuando cualquier participante reportó y permitiría deducir
 * al denunciante, así que jamás debe derivarse «Reportado» de él. Solo cuenta `reportedByMe` (BACK #196): ausente o null equivale a false.
 */
export function parseMessage(value: unknown): ConversationMessageResponse {
  if (!isObject(value) || !isPositiveId(value.id) || !isPositiveId(value.conversationId) || !isPositiveId(value.senderUserId)
    || !isText(value.senderName) || !isText(value.senderRole) || !isText(value.content)
    || !isText(value.sentAt)) return invalidResponse();
  if (value.reportedByMe !== undefined && value.reportedByMe !== null && typeof value.reportedByMe !== 'boolean') return invalidResponse();
  return {
    id: value.id, conversationId: value.conversationId, senderUserId: value.senderUserId, senderName: value.senderName,
    // Un rol desconocido no invalida la página: queda en null (sin etiqueta de rol y nunca «mío»).
    senderRole: MESSAGING_ROLES.find(role => role === value.senderRole) ?? null, content: value.content, sentAt: value.sentAt, reportedByMe: value.reportedByMe === true,
  };
}

export function parsePage<T>(value: unknown, paging: { page: number; size: number }, parse: (item: unknown) => T): PagedMessagingResponse<T> {
  if (!isObject(value) || !Array.isArray(value.content)) return invalidResponse();
  const { totalElements, totalPages } = value;
  if (value.page !== paging.page || value.size !== paging.size || !isInt(totalElements, 0, Number.MAX_SAFE_INTEGER)
    || !isInt(totalPages, 0, Number.MAX_SAFE_INTEGER) || value.content.length > paging.size) return invalidResponse();
  return { content: value.content.map(parse), page: paging.page, size: paging.size, totalElements, totalPages };
}

function parseReport(value: unknown): MessageReportResponse {
  if (!isObject(value) || !isPositiveId(value.id) || !isPositiveId(value.messageId) || !isPositiveId(value.conversationId)) return invalidResponse();
  return value as unknown as MessageReportResponse;
}

function parseTeacher(value: unknown): GuardianStudentTeacherResponse {
  if (!isObject(value) || !isPositiveId(value.teacherId) || !isText(value.fullName) || !Array.isArray(value.courses) || !value.courses.every(isText)) return invalidResponse();
  return { teacherId: value.teacherId, fullName: value.fullName, courses: value.courses as string[] };
}

/** Texto a enviar: recortado y de 1 a 2000 caracteres. */
function cleanContent(value: unknown, what: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new MessagingValidationError(`Escribe ${what}.`);
  if (text.length > CONTENT_MAX) throw new MessagingValidationError(`${what[0].toUpperCase()}${what.slice(1)} no puede superar los ${CONTENT_MAX} caracteres.`);
  return text;
}

/**
 * Mensajería supervisada del usuario autenticado (DOCENTE, APODERADO y ESTUDIANTE). El backend resuelve al usuario desde el JWT:
 * ningún método recibe un identificador de usuario. La interfaz decide con `useCan('conversation.*')` y `useCan('message.report')`.
 * Todos los métodos aceptan un `AbortSignal` para cancelar la petición.
 */
export const messagingService = {
  /**
   * Conversaciones propias, de la de actividad más reciente a la más antigua (`GET /v1/me/conversations`).
   * @throws MessagingValidationError si `page` o `size` no cumplen el contrato (sin llamar al servidor).
   */
  async list(query: MessagingPageQuery = {}, signal?: AbortSignal): Promise<PagedMessagingResponse<ConversationSummaryResponse>> {
    const paging = pagingOf(query);
    const response = await httpClient.get<unknown>(BASE, { params: paging, signal });
    return parsePage(response.data, paging, item => parseConversation(item));
  },

  /** Detalle y participantes de una conversación propia (`GET /v1/me/conversations/{id}`). */
  async detail(id: number, signal?: AbortSignal): Promise<ConversationSummaryResponse> {
    const safeId = requireId(id, 'La conversación');
    const response = await httpClient.get<unknown>(`${BASE}/${safeId}`, { signal });
    return parseConversation(response.data, safeId);
  },

  /**
   * Mensajes de una conversación, del más reciente al más antiguo (`GET /v1/me/conversations/{id}/messages`). La lectura no depende del horario.
   * @throws MessagingValidationError si el id o la paginación no son válidos.
   */
  async messages(id: number, query: MessagingPageQuery = {}, signal?: AbortSignal): Promise<PagedMessagingResponse<ConversationMessageResponse>> {
    const safeId = requireId(id, 'La conversación');
    const paging = pagingOf(query);
    const response = await httpClient.get<unknown>(`${BASE}/${safeId}/messages`, { params: paging, signal });
    return parsePage(response.data, paging, item => {
      const message = parseMessage(item);
      if (message.conversationId !== safeId) return invalidResponse();
      return message;
    });
  },

  /**
   * Inicia una conversación (`POST /v1/me/conversations`, 201). El apoderado debe indicar `teacherId`; el docente no.
   * @throws MessagingValidationError si algún campo no cumple el contrato (sin llamar al servidor).
   */
  async create(request: CreateConversationRequest, signal?: AbortSignal): Promise<ConversationSummaryResponse> {
    const body: CreateConversationRequest = { studentId: requireId(request.studentId, 'El alumno') };
    if (request.teacherId !== undefined) body.teacherId = requireId(request.teacherId, 'El docente');
    if (request.subject !== undefined && request.subject.trim() !== '') {
      const subject = request.subject.trim();
      if (subject.length > SUBJECT_MAX) throw new MessagingValidationError(`El asunto no puede superar los ${SUBJECT_MAX} caracteres.`);
      body.subject = subject;
    }
    if (request.includeStudent !== undefined) body.includeStudent = request.includeStudent === true;
    if (request.initialMessage !== undefined) body.initialMessage = cleanContent(request.initialMessage, 'el mensaje inicial');
    const response = await httpClient.post<unknown>(BASE, body, { signal });
    return parseConversation(response.data);
  },

  /**
   * Envía un mensaje de texto (`POST /v1/me/conversations/{id}/messages`, 201). Fuera de 8:00 a 18:00 (Lima) el backend responde 409.
   * @throws MessagingValidationError si el contenido queda vacío o supera 2000 caracteres.
   */
  async send(id: number, content: string, signal?: AbortSignal): Promise<ConversationMessageResponse> {
    const safeId = requireId(id, 'La conversación');
    const text = cleanContent(content, 'un mensaje');
    const response = await httpClient.post<unknown>(`${BASE}/${safeId}/messages`, { content: text }, { signal });
    const message = parseMessage(response.data);
    if (message.conversationId !== safeId) return invalidResponse();
    return message;
  },

  /**
   * Reporta un mensaje a la Dirección (`POST /v1/me/conversations/{id}/messages/{messageId}/reports`, 201).
   * @throws MessagingValidationError si el motivo está vacío o supera 500 caracteres.
   */
  async report(id: number, messageId: number, reason: string, signal?: AbortSignal): Promise<MessageReportResponse> {
    const safeId = requireId(id, 'La conversación');
    const safeMessageId = requireId(messageId, 'El mensaje');
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (!text) throw new MessagingValidationError('Indica el motivo del reporte.');
    if (text.length > REASON_MAX) throw new MessagingValidationError(`El motivo no puede superar los ${REASON_MAX} caracteres.`);
    const response = await httpClient.post<unknown>(`${BASE}/${safeId}/messages/${safeMessageId}/reports`, { reason: text }, { signal });
    return parseReport(response.data);
  },

  /**
   * Docentes contactables de un alumno del apoderado (`GET /v1/guardian/students/{studentId}/teachers`, solo APODERADO). `[]` si no hay.
   * Su `teacherId` es el que recibe `create`.
   */
  async guardianStudentTeachers(studentId: number, signal?: AbortSignal): Promise<GuardianStudentTeacherResponse[]> {
    const safeId = requireId(studentId, 'El alumno');
    const response = await httpClient.get<unknown>(`${TEACHERS_BASE}/${safeId}/teachers`, { signal });
    if (!Array.isArray(response.data)) return invalidResponse();
    return response.data.map(parseTeacher);
  },
};

/** Estado HTTP de un error con respuesta; vacío si no es un error HTTP. */
export function messagingHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Código del contrato de mensajería que acompaña al error, o null. */
export function messagingErrorCode(error: unknown): MessagingErrorCode | null {
  return contractErrorCode(error, MESSAGING_CONTRACT_STATUSES);
}

export const OUTSIDE_HOURS_MESSAGE = 'Solo puedes enviar mensajes de 8:00 a 18:00. Puedes leer la conversación en cualquier momento.';
export const BLOCKED_BY_FILTER_MESSAGE = 'Tu mensaje no se envió porque contiene palabras no permitidas. Revísalo y vuelve a intentarlo.';

/** 409 MESSAGING_OUTSIDE_HOURS: el envío quedó fuera del horario. */
export const isOutsideHours = (error: unknown): boolean => messagingErrorCode(error) === 'MESSAGING_OUTSIDE_HOURS';
/** 422 MESSAGE_BLOCKED_BY_FILTER: el mensaje no se guardó; el texto debe conservarse en el campo. */
export const isBlockedByFilter = (error: unknown): boolean => messagingErrorCode(error) === 'MESSAGE_BLOCKED_BY_FILTER';

export type MessagingAction = 'list' | 'detail' | 'messages' | 'create' | 'send' | 'report' | 'teachers';

const FALLBACKS: Record<MessagingAction, string> = {
  list: 'No se pudieron cargar las conversaciones. Intenta nuevamente.',
  detail: 'No se pudo cargar la conversación. Intenta nuevamente.',
  messages: 'No se pudieron cargar los mensajes. Intenta nuevamente.',
  create: 'No se pudo crear la conversación. Intenta nuevamente.',
  send: 'No se pudo enviar el mensaje. Intenta nuevamente.',
  report: 'No se pudo enviar el reporte. Intenta nuevamente.',
  teachers: 'No se pudieron cargar los docentes. Intenta nuevamente.',
};

const CODE_MESSAGES: Partial<Record<MessagingErrorCode, string>> = {
  MESSAGING_OUTSIDE_HOURS: OUTSIDE_HOURS_MESSAGE,
  MESSAGE_BLOCKED_BY_FILTER: BLOCKED_BY_FILTER_MESSAGE,
  CONVERSATION_ACCESS_DENIED: FORBIDDEN_ACTION_MESSAGE,
  CONVERSATION_CREATION_FORBIDDEN: FORBIDDEN_ACTION_MESSAGE,
  TEACHER_CONTEXT_NOT_AVAILABLE: FORBIDDEN_ACTION_MESSAGE,
  GUARDIAN_CONTEXT_NOT_AVAILABLE: FORBIDDEN_ACTION_MESSAGE,
  USER_CONTEXT_NOT_AVAILABLE: FORBIDDEN_ACTION_MESSAGE,
  CONVERSATION_NOT_FOUND: 'La conversación ya no está disponible.',
  MESSAGE_NOT_FOUND: 'El mensaje ya no está disponible.',
  TEACHER_NOT_ASSIGNED_TO_SECTION: 'Solo puedes escribir sobre alumnos de tus secciones.',
  GUARDIAN_NOT_PRIMARY_FOR_STUDENT: 'Solo el apoderado principal puede iniciar conversaciones.',
  PRIMARY_GUARDIAN_UNAVAILABLE: 'El alumno no tiene un apoderado principal con cuenta activa.',
  STUDENT_ACCOUNT_UNAVAILABLE: 'El alumno no tiene una cuenta activa; desmarca "Incluir al alumno".',
  TEACHER_ACCOUNT_UNAVAILABLE: 'El docente no está disponible.',
  TEACHER_NOT_AVAILABLE: 'El docente no está disponible.',
  STUDENT_ENROLLMENT_NOT_AVAILABLE: 'El alumno no tiene una matrícula activa.',
  MESSAGING_VALIDATION_ERROR: 'Revisa el mensaje e intenta nuevamente.',
};

/** Mensaje en español para el usuario. Nunca usa el `message` del backend. */
export function messagingErrorMessage(error: unknown, action: MessagingAction = 'list'): string {
  if (error instanceof MessagingValidationError) return error.message;
  const fallback = FALLBACKS[action];
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  const code = messagingErrorCode(error);
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code]!;
  switch (error.response.status) {
    case 400: return CODE_MESSAGES.MESSAGING_VALIDATION_ERROR!;
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return FORBIDDEN_ACTION_MESSAGE;
    default: return fallback;
  }
}
