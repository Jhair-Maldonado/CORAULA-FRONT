/**
 * Contrato de la mensajería supervisada (FRONT #187; backend `docs/messaging-conversations.md` y `docs/messaging-moderation.md`).
 * Rutas: `/api/v1/me/conversations` (DOCENTE, APODERADO, ESTUDIANTE) y `/api/v1/guardian/students/{studentId}/teachers` (APODERADO).
 * Sin adjuntos en ningún DTO. Fechas: instante ISO-8601 UTC.
 */

/** Rol de quien reporta, escribe o resuelve en la moderación (BACK #199): puede ser cualquiera de las cinco cuentas. */
export type ModerationRoleApi = 'ADMINISTRADOR' | 'DIRECTIVO' | 'DOCENTE' | 'APODERADO' | 'ESTUDIANTE';
export const MODERATION_ROLES: readonly ModerationRoleApi[] = ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'];

/** Rol de un participante tal como lo emite el backend. */
export type MessagingRoleApi = 'DOCENTE' | 'APODERADO' | 'ESTUDIANTE';

export const MESSAGING_ROLES: readonly MessagingRoleApi[] = ['DOCENTE', 'APODERADO', 'ESTUDIANTE'];

/** Asunto de la conversación: máximo 150 caracteres. */
export const SUBJECT_MAX = 150;
/** Contenido de un mensaje (o mensaje inicial): 1 a 2000 caracteres tras recortar espacios. */
export const CONTENT_MAX = 2000;
/** Motivo de un reporte: obligatorio, máximo 500 caracteres. */
export const REASON_MAX = 500;
/** Tamaño máximo de página que acepta el backend. */
export const PAGE_SIZE_MAX = 100;

export interface ConversationParticipantResponse {
  userId: number;
  role: MessagingRoleApi;
  fullName: string;
  joinedAt: string;
}

/** ConversationSummaryView. `subject` y `lastMessageAt` pueden ser null. */
export interface ConversationSummaryResponse {
  id: number;
  subject: string | null;
  studentId: number;
  studentName: string;
  sectionId: number;
  createdAt: string;
  lastMessageAt: string | null;
  participants: ConversationParticipantResponse[];
}

/**
 * ConversationMessageView. `reportedByMe` es true si el usuario autenticado tiene un reporte abierto sobre el mensaje.
 * Ausente (backend anterior a BACK #196) equivale a false. El campo `reportedOpen` del backend actual no forma parte del modelo.
 */
export interface ConversationMessageResponse {
  id: number;
  conversationId: number;
  senderUserId: number;
  senderName: string;
  /** Null si el backend envía un rol que este front no conoce: el mensaje se pinta sin etiqueta de rol. */
  senderRole: MessagingRoleApi | null;
  content: string;
  sentAt: string;
  reportedByMe: boolean;
}

/** Estado de un reporte o alerta de moderación. */
export type ModerationStatusApi = 'OPEN' | 'RESOLVED';
export const MODERATION_STATUSES: readonly ModerationStatusApi[] = ['OPEN', 'RESOLVED'];

/** Tipo de alerta de mensajería: intento bloqueado por el filtro o mensaje reportado. */
export type MessagingAlertTypeApi = 'BLOCKED_TERM' | 'MESSAGE_REPORTED';
export const ALERT_TYPES: readonly MessagingAlertTypeApi[] = ['BLOCKED_TERM', 'MESSAGE_REPORTED'];

/** Término filtrado: 1 a 100 caracteres tras recortar espacios. */
export const TERM_MAX = 100;

/**
 * MessageReportView (FRONT #188 completa el contrato de #187). Los cuatro campos de nombre llegan con BACK #199 y son opcionales:
 * ausente, null o inválido se normaliza a null. El backend usa «Usuario no disponible» / «Alumno no disponible» si no hay nombre.
 */
export interface MessageReportResponse {
  id: number;
  messageId: number;
  conversationId: number;
  reportedByUserId: number;
  reason: string;
  status: ModerationStatusApi;
  createdAt: string;
  resolvedByUserId: number | null;
  resolutionReason: string | null;
  resolvedAt: string | null;
  /** Quien reportó. */
  reporterName?: string | null;
  /** Null si el rol es desconocido o falta. */
  reporterRole?: ModerationRoleApi | null;
  resolvedByName?: string | null;
  studentName?: string | null;
}

/** ForbiddenTermView (`/api/v1/management/messaging/terms`). */
export interface ForbiddenTermResponse {
  id: number;
  term: string;
  normalizedTerm: string;
  active: boolean;
  createdByUserId: number;
  createdAt: string;
}

/**
 * MessagingAlertView (`/api/v1/management/messaging/alerts`). `userName`/`userRole` son quien intentó enviar (BLOCKED_TERM) o quien
 * reportó (MESSAGE_REPORTED). Los cuatro campos de nombre llegan con BACK #199 y son opcionales (ausente o inválido: null).
 * `studentName` es null si la alerta no tiene conversación.
 */
export interface MessagingAlertResponse {
  id: number;
  type: MessagingAlertTypeApi;
  conversationId: number | null;
  messageId: number | null;
  reportId: number | null;
  userId: number;
  detail: string;
  status: ModerationStatusApi;
  createdAt: string;
  resolvedByUserId: number | null;
  resolutionReason: string | null;
  resolvedAt: string | null;
  userName?: string | null;
  userRole?: ModerationRoleApi | null;
  resolvedByName?: string | null;
  studentName?: string | null;
}

/** Respuesta de `POST /api/v1/management/messaging/conversations/{id}/supervise`: conversación y una página de mensajes (más recientes primero). */
export interface SupervisedConversationResponse {
  conversation: ConversationSummaryResponse;
  messages: PagedMessagingResponse<ConversationMessageResponse>;
}

/** Filtros de las bandejas de reportes y alertas (todos opcionales). */
export interface ModerationQuery extends MessagingPageQuery {
  status?: ModerationStatusApi;
}

export interface AlertsQuery extends ModerationQuery {
  type?: MessagingAlertTypeApi;
}

/** PagedResponse del backend (page base 0). */
export interface PagedMessagingResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface MessagingPageQuery {
  /** Base 0. */
  page?: number;
  /** De 1 a 100 (20 por defecto). */
  size?: number;
}

/** POST /api/v1/me/conversations. El apoderado envía `teacherId`; el docente lo omite. */
export interface CreateConversationRequest {
  studentId: number;
  teacherId?: number;
  subject?: string;
  /** Por defecto true: el alumno participa del hilo. */
  includeStudent?: boolean;
  initialMessage?: string;
}

/** GET /api/v1/guardian/students/{studentId}/teachers. `teacherId` es el que recibe el POST de conversaciones. */
export interface GuardianStudentTeacherResponse {
  teacherId: number;
  fullName: string;
  courses: string[];
}
