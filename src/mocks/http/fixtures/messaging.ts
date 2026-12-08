// Rutas simuladas de la mensajería supervisada (FRONT #187): /v1/me/conversations y /v1/guardian/students/{id}/teachers.
// Réplica de MeConversationsController y MessagingConversationsService (origin/develop @ 94ff884): solo los participantes leen y escriben;
// un tercero recibe 403 CONVERSATION_ACCESS_DENIED y un id inexistente 404 CONVERSATION_NOT_FOUND; el envío solo corre de 08:00 a 18:00 (Lima)
// con 409 MESSAGING_OUTSIDE_HOURS; un término bloqueado responde 422 MESSAGE_BLOCKED_BY_FILTER y el mensaje no se guarda.
// Moderación de la Dirección (FRONT #188): /v1/management/messaging/* (términos, reportes, alertas y lectura supervisada), solo ADMINISTRADOR.
// Réplica de ManagementMessagingController y MessagingModerationService: los códigos y estados de error siguen el contrato.
// Datos ficticios. La docente de la sesión es Rosa (201), el apoderado Elena (principal de 57, 58 y 61) y el alumno Ana (57).
//
// RELOJ: `store.messaging.now()` decide el horario. Por defecto devuelve las 10:00 de Lima del día de `store.now()`, así la vista es
// utilizable con `npm run dev:mock` a cualquier hora (la interfaz usa el mismo criterio en MOCK; ver `messagingClock`).
// Las pruebas lo sustituyen: `store.messaging.now = () => new Date('2026-11-02T23:30:00Z')` (18:30 en Lima).
import type { BackendRole } from '@/types';
import type {
  ConversationMessageResponse, ConversationParticipantResponse, ConversationSummaryResponse, ForbiddenTermResponse, MessageReportResponse,
  MessagingAlertResponse, MessagingAlertTypeApi, MessagingRoleApi, ModerationStatusApi,
} from '@/types/messagingApi';
import { ALERT_TYPES, CONTENT_MAX, MODERATION_STATUSES, REASON_MAX, SUBJECT_MAX, TERM_MAX } from '@/types/messagingApi';
import { isWithinSendingHours } from '@/lib/messagingSchedule';
import { asObject, fail, ok, pageOf, pageParams, positiveInt, type MockReply, type MockRoute } from '../mockHttp';
import { limaDayOf, studentFullName, type MockStore } from './shared';

const HOUR_MS = 3_600_000;
const SENDERS: readonly BackendRole[] = ['DOCENTE', 'APODERADO', 'ESTUDIANTE'];
const INITIATORS: readonly BackendRole[] = ['DOCENTE', 'APODERADO'];
const GUARDIAN: readonly BackendRole[] = ['APODERADO'];
const ADMIN: readonly BackendRole[] = ['ADMINISTRADOR'];
/** Usuario ficticio de la Dirección (quien crea términos y resuelve). */
const ADMIN_USER_ID = 900;

/** Usuarios ficticios de la mensajería: cuenta de la sesión → id de usuario. */
export const MOCK_MESSAGING_USERS: Readonly<Record<string, number>> = {
  'docente@demo.local': 960,
  'padre@demo.local': 970,
  'alumno@demo.local': 980,
};
/** Estudiantes con cuenta de acceso (participan si `includeStudent`): Ana (57) y Luis (58). Sofía (61) no tiene cuenta. */
const STUDENT_ACCOUNTS: Readonly<Record<number, number>> = { 57: 980, 58: 981 };
const CARLOS_USER_ID = 961;
const GUARDIAN_USER_ID = 970;
const GUARDIAN_NAME = 'Elena Arias Demo';
const ADMIN_NAME = 'Dirección Escolar Demo';
/** Término ficticio del filtro de palabras. */
export const MOCK_BLOCKED_TERM = 'palabraprueba';

/** Mensaje guardado: `reportedByMe` no se almacena, se calcula por sesión a partir de los reportes abiertos. */
export type MockStoredMessage = Omit<ConversationMessageResponse, 'reportedByMe'>;

/** Lectura supervisada registrada (auditoría CONVERSATION_SUPERVISED): una por cada página pedida. */
export interface MockSupervision { conversationId: number; reason: string; page: number; size: number }

export interface MockMessaging {
  conversations: ConversationSummaryResponse[];
  /** Mensajes de todas las conversaciones, en orden de inserción. */
  messages: MockStoredMessage[];
  reports: MessageReportResponse[];
  /** Términos filtrados; el filtro de envío usa solo los activos, por su forma normalizada. */
  terms: ForbiddenTermResponse[];
  alerts: MessagingAlertResponse[];
  /** Auditoría de lecturas supervisadas. */
  supervisions: MockSupervision[];
  /** Reloj del horario de envío. */
  now: () => Date;
  nextId: () => number;
}

/** Las 10:00 de Lima del día del reloj del store: siempre dentro del horario de envío. */
function inHoursClock(storeNow: () => Date): () => Date {
  return () => new Date(`${limaDayOf(storeNow())}T10:00:00-05:00`);
}

/** Siembra las conversaciones ficticias, con fechas relativas a `now`. */
export function seedMessaging(storeNow: () => Date): MockMessaging {
  let counter = 100;
  const nextId = () => ++counter;
  const at = (hoursAgo: number) => new Date(storeNow().getTime() - hoursAgo * HOUR_MS).toISOString();
  const person = (userId: number, role: MessagingRoleApi, fullName: string, hoursAgo: number): ConversationParticipantResponse =>
    ({ userId, role, fullName, joinedAt: at(hoursAgo) });
  const rosa = (h: number) => person(960, 'DOCENTE', 'Rosa Quispe Demo', h);
  const carlos = (h: number) => person(CARLOS_USER_ID, 'DOCENTE', 'Carlos Huamán Demo', h);
  const elena = (h: number) => person(GUARDIAN_USER_ID, 'APODERADO', GUARDIAN_NAME, h);
  const ana = (h: number) => person(980, 'ESTUDIANTE', 'Ana Arias Demo', h);
  const luis = (h: number) => person(981, 'ESTUDIANTE', 'Luis Arias Demo', h);

  const conversations: ConversationSummaryResponse[] = [
    // Hilo compartido apoderado-alumno-docente: lo ven los tres usuarios de la sesión.
    { id: 1, subject: 'Tarea de fracciones', studentId: 57, studentName: 'Ana Arias Demo', sectionId: 10, createdAt: at(52), lastMessageAt: at(3), participants: [rosa(52), elena(52), ana(52)] },
    // Solo docente y apoderado (sin alumno).
    { id: 2, subject: null, studentId: 61, studentName: 'Sofía Arias Demo', sectionId: 10, createdAt: at(30), lastMessageAt: at(26), participants: [rosa(30), elena(30)] },
    // Otro docente: lo ve el apoderado, no la docente ni Ana.
    { id: 3, subject: 'Experimento del laboratorio', studentId: 58, studentName: 'Luis Arias Demo', sectionId: 12, createdAt: at(80), lastMessageAt: at(70), participants: [carlos(80), elena(80), luis(80)] },
  ];
  const msg = (conversationId: number, sender: ConversationParticipantResponse, content: string, hoursAgo: number): MockStoredMessage =>
    ({ id: nextId(), conversationId, senderUserId: sender.userId, senderName: sender.fullName, senderRole: sender.role, content, sentAt: at(hoursAgo) });
  const messages: MockStoredMessage[] = [
    msg(1, rosa(0), 'Buenos días. Recuerden practicar los ejercicios de fracciones de la página 24.', 52),
    msg(1, elena(0), 'Gracias, profesora. Ana los repasará esta tarde.', 50),
    msg(1, ana(0), 'Profesora, ¿los ejercicios 5 y 6 también son para mañana?', 4),
    msg(1, rosa(0), 'Sí, Ana. Los cuatro últimos son opcionales.', 3),
    msg(2, rosa(0), 'Buenas tardes. Quería comentarle que Sofía participó muy bien en la exposición.', 30),
    msg(2, elena(0), 'Muchas gracias por avisarme, profesora.', 26),
    msg(3, carlos(0), 'Recuerden traer el material del experimento el jueves.', 80),
    msg(3, elena(0), 'Entendido, profesor. Luis lo llevará.', 70),
  ];
  // Moderación: un reporte abierto de Carlos (961) sobre un mensaje de Elena, uno resuelto de Elena sobre un mensaje de la docente,
  // y términos, alertas de cada tipo (una BLOCKED_TERM sin conversación, como al bloquearse el mensaje inicial de una conversación nueva).
  const openReported = messages.find(m => m.conversationId === 3 && m.senderRole === 'APODERADO')!;
  const resolvedReported = messages.find(m => m.conversationId === 1 && m.senderRole === 'DOCENTE')!;
  const reports: MessageReportResponse[] = [
    { id: nextId(), messageId: openReported.id, conversationId: 3, reportedByUserId: CARLOS_USER_ID, reason: 'El mensaje no corresponde a la actividad.', status: 'OPEN', createdAt: at(5), resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
      reporterName: 'Carlos Huamán Demo', reporterRole: 'DOCENTE', resolvedByName: null, studentName: 'Luis Arias Demo' },
    { id: nextId(), messageId: resolvedReported.id, conversationId: 1, reportedByUserId: GUARDIAN_USER_ID, reason: 'Tono poco cordial en el mensaje.', status: 'RESOLVED', createdAt: at(40), resolvedByUserId: ADMIN_USER_ID, resolutionReason: 'Se conversó con las partes y se aclaró el mensaje.', resolvedAt: at(36),
      reporterName: GUARDIAN_NAME, reporterRole: 'APODERADO', resolvedByName: ADMIN_NAME, studentName: 'Ana Arias Demo' },
  ];
  const term = (id: number, text: string, hoursAgo: number): ForbiddenTermResponse => ({ id, term: text, normalizedTerm: normalize(text), active: true, createdByUserId: ADMIN_USER_ID, createdAt: at(hoursAgo) });
  const terms = [term(1, MOCK_BLOCKED_TERM, 200), term(2, 'Frase de ejemplo', 100)];
  const alertOf = (over: Partial<MessagingAlertResponse> & Pick<MessagingAlertResponse, 'type' | 'userId' | 'detail' | 'createdAt'>): MessagingAlertResponse => ({
    id: nextId(), conversationId: null, messageId: null, reportId: null, status: 'OPEN', resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
    userName: null, userRole: null, resolvedByName: null, studentName: null, ...over,
  });
  const alerts: MessagingAlertResponse[] = [
    alertOf({ type: 'MESSAGE_REPORTED', conversationId: 3, messageId: openReported.id, reportId: reports[0].id, userId: CARLOS_USER_ID, detail: reports[0].reason, createdAt: reports[0].createdAt,
      userName: 'Carlos Huamán Demo', userRole: 'DOCENTE', studentName: 'Luis Arias Demo' }),
    alertOf({ type: 'MESSAGE_REPORTED', conversationId: 1, messageId: resolvedReported.id, reportId: reports[1].id, userId: GUARDIAN_USER_ID, detail: reports[1].reason, createdAt: reports[1].createdAt,
      status: 'RESOLVED', resolvedByUserId: ADMIN_USER_ID, resolutionReason: reports[1].resolutionReason, resolvedAt: reports[1].resolvedAt,
      userName: GUARDIAN_NAME, userRole: 'APODERADO', resolvedByName: ADMIN_NAME, studentName: 'Ana Arias Demo' }),
    alertOf({ type: 'BLOCKED_TERM', conversationId: 1, userId: GUARDIAN_USER_ID, detail: `${BLOCKED_DETAIL}${MOCK_BLOCKED_TERM}`, createdAt: at(8),
      userName: GUARDIAN_NAME, userRole: 'APODERADO', studentName: 'Ana Arias Demo' }),
    // Bloqueo al crear una conversación nueva: sin conversación ni alumno.
    alertOf({ type: 'BLOCKED_TERM', conversationId: null, userId: 960, detail: `${BLOCKED_DETAIL}Frase de ejemplo`, createdAt: at(12), userName: 'Rosa Quispe Demo', userRole: 'DOCENTE' }),
    // Alerta histórica huérfana y sin nombre ni rol (la bandeja muestra «No disponible»): sin reporte ni mensaje, el backend responde
    // 409 ALERT_REPORT_NOT_AVAILABLE al resolverla.
    alertOf({ type: 'MESSAGE_REPORTED', conversationId: 2, userId: 990, detail: 'Reporte antiguo de un mensaje ya eliminado.', createdAt: at(300) }),
  ];
  return { conversations, messages, reports, terms, alerts, supervisions: [], now: inHoursClock(storeNow), nextId };
}

const BLOCKED_DETAIL = 'Intento de envío bloqueado por término filtrado: ';

/** Misma normalización del backend: minúsculas, sin tildes ni separadores. */
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s._-]+/g, '');
/** Término activo que bloquea el texto, o undefined. */
const blockingTerm = (m: MockMessaging, text: string): ForbiddenTermResponse | undefined => {
  const n = normalize(text);
  return m.terms.find(term => term.active && n.includes(term.normalizedTerm));
};

const userIdOf = (email: string): number | undefined => MOCK_MESSAGING_USERS[email];
const invalid = () => fail(400, 'Solicitud de mensajería inválida.', 'MESSAGING_VALIDATION_ERROR');
const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
};
const isReply = (value: unknown): value is MockReply => typeof value === 'object' && value !== null && 'status' in value;
const lastActivity = (c: ConversationSummaryResponse) => Date.parse(c.lastMessageAt ?? c.createdAt);

/** Conversación pedida si el usuario participa; si no, la respuesta de error del backend. */
function ownConversation(store: MockStore, idRaw: string, email: string): ConversationSummaryResponse | MockReply {
  const id = positiveInt(idRaw);
  if (id === null) return invalid();
  const conversation = store.messaging.conversations.find(c => c.id === id);
  if (!conversation) return fail(404, 'Conversación no encontrada.', 'CONVERSATION_NOT_FOUND');
  const uid = userIdOf(email);
  if (uid === undefined || !conversation.participants.some(p => p.userId === uid)) return fail(403, 'No participas en esta conversación.', 'CONVERSATION_ACCESS_DENIED');
  return conversation;
}

/** Mensaje como lo ve el usuario de la sesión: `reportedByMe` solo si ese usuario tiene un reporte abierto sobre él. */
function viewOf(m: MockMessaging, message: MockStoredMessage, email: string | undefined): ConversationMessageResponse {
  const uid = email ? userIdOf(email) : undefined;
  return { ...message, reportedByMe: uid !== undefined && m.reports.some(r => r.messageId === message.id && r.status === 'OPEN' && r.reportedByUserId === uid) };
}

/** Participante (nombre y rol) de cualquier conversación sembrada, para completar los nombres de reportes y alertas nuevos. */
function participantOf(m: MockMessaging, userId: number): ConversationParticipantResponse | undefined {
  return m.conversations.flatMap(c => c.participants).find(p => p.userId === userId);
}

const studentNameOf = (m: MockMessaging, conversationId: number | null): string | null =>
  conversationId === null ? null : m.conversations.find(c => c.id === conversationId)?.studentName ?? null;

/** Alerta BLOCKED_TERM del intento bloqueado (el mensaje no se guarda). `conversationId` es null si fue al crear la conversación. */
function recordBlocked(store: MockStore, term: ForbiddenTermResponse, userId: number, conversationId: number | null): void {
  const m = store.messaging;
  const who = participantOf(m, userId);
  m.alerts.push({
    id: m.nextId(), type: 'BLOCKED_TERM', conversationId, messageId: null, reportId: null, userId, detail: `${BLOCKED_DETAIL}${term.term}`,
    status: 'OPEN', createdAt: store.now().toISOString(), resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
    userName: who?.fullName ?? null, userRole: who?.role ?? null, resolvedByName: null, studentName: studentNameOf(m, conversationId),
  });
}

function appendMessage(store: MockStore, conversation: ConversationSummaryResponse, sender: ConversationParticipantResponse, content: string): MockStoredMessage {
  const m = store.messaging;
  const message: MockStoredMessage = {
    id: m.nextId(), conversationId: conversation.id, senderUserId: sender.userId, senderName: sender.fullName, senderRole: sender.role,
    content, sentAt: store.now().toISOString(),
  };
  m.messages.push(message);
  conversation.lastMessageAt = message.sentAt;
  return message;
}

/** Sección activa y docentes (con cursos) de un alumno del store. */
function sectionTeachers(store: MockStore, sectionId: number) {
  const byTeacher = new Map<number, Set<string>>();
  for (const sc of store.sectionCourses.filter(x => x.active && x.sectionId === sectionId && x.teacherId !== null)) {
    const course = store.courses.find(c => c.id === sc.courseId);
    const teacher = store.teachers.find(t => t.id === sc.teacherId && t.active && t.accountActive);
    if (!teacher || !course) continue;
    byTeacher.set(teacher.id, (byTeacher.get(teacher.id) ?? new Set()).add(course.name));
  }
  return [...byTeacher.entries()]
    .map(([teacherId, courses]) => ({ teacherId, fullName: store.teachers.find(t => t.id === teacherId)!.fullName, courses: [...courses].sort((a, b) => a.localeCompare(b, 'es')) }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es') || a.teacherId - b.teacherId);
}

const teacherUserId = (teacherId: number): number => (teacherId === 201 ? 960 : teacherId === 202 ? CARLOS_USER_ID : 960 + teacherId);

const MODERATION = '/v1/management/messaging';

/** status/type opcionales, sin distinguir mayúsculas; un valor fuera de la lista es 400. */
function enumFilter<T extends string>(raw: string | undefined, allowed: readonly T[]): T | undefined | null {
  if (raw === undefined) return undefined;
  const upper = raw.toUpperCase();
  return allowed.find(value => value === upper) ?? null;
}

const newestFirst = <T extends { createdAt: string; id: number }>(a: T, b: T) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;

/** Resuelve un reporte o alerta abierto: 404 si no existe, 409 si ya estaba resuelto. */
function resolveInto<T extends { id: number; status: ModerationStatusApi; resolvedByUserId: number | null; resolutionReason: string | null; resolvedAt: string | null }>(
  store: MockStore, items: T[], idRaw: string, body: unknown, notFound: [string, string], already: [string, string],
): MockReply {
  const id = positiveInt(idRaw);
  const reason = text(asObject(body).reason, REASON_MAX);
  if (id === null || reason === null) return invalid();
  const item = items.find(x => x.id === id);
  if (!item) return fail(404, notFound[1], notFound[0]);
  if (item.status === 'RESOLVED') return fail(409, already[1], already[0]);
  Object.assign(item, { status: 'RESOLVED', resolvedByUserId: ADMIN_USER_ID, resolvedByName: ADMIN_NAME, resolutionReason: reason, resolvedAt: store.now().toISOString() });
  return ok(item);
}

const moderationRoutes: MockRoute[] = [
  {
    method: 'GET', pattern: `${MODERATION}/terms`, roles: ADMIN,
    handler: ({ store }) => ok([...store.messaging.terms].sort((a, b) => a.id - b.id)),
  },
  {
    method: 'POST', pattern: `${MODERATION}/terms`, roles: ADMIN,
    handler: ({ store, body }) => {
      const term = text(asObject(body).term, TERM_MAX);
      if (term === null) return invalid();
      const normalized = normalize(term);
      if (!/[a-z0-9]/.test(normalized)) return invalid();
      const m = store.messaging;
      if (m.terms.some(t => t.normalizedTerm === normalized)) return fail(409, 'El término ya existe.', 'DUPLICATE_FORBIDDEN_TERM');
      const created: ForbiddenTermResponse = { id: Math.max(0, ...m.terms.map(t => t.id)) + 1, term, normalizedTerm: normalized, active: true, createdByUserId: ADMIN_USER_ID, createdAt: store.now().toISOString() };
      m.terms.push(created);
      return ok(created, 201);
    },
  },
  {
    method: 'DELETE', pattern: `${MODERATION}/terms/:id`, roles: ADMIN,
    handler: ({ store, params }) => {
      const id = positiveInt(params.id);
      if (id === null) return invalid();
      const index = store.messaging.terms.findIndex(t => t.id === id);
      if (index < 0) return fail(404, 'Término no encontrado.', 'FORBIDDEN_TERM_NOT_FOUND');
      store.messaging.terms.splice(index, 1);
      return ok(undefined, 204);
    },
  },
  {
    method: 'GET', pattern: `${MODERATION}/reports`, roles: ADMIN,
    handler: ({ store, query }) => {
      const paging = pageParams(query);
      const status = enumFilter<ModerationStatusApi>(query.status, MODERATION_STATUSES);
      if (!paging || status === null) return invalid();
      const items = store.messaging.reports.filter(r => !status || r.status === status).sort(newestFirst);
      return ok(pageOf(items, paging.page, paging.size));
    },
  },
  {
    method: 'POST', pattern: `${MODERATION}/reports/:id/resolve`, roles: ADMIN,
    handler: ({ store, params, body }) => {
      const reply = resolveInto(store, store.messaging.reports, params.id, body, ['REPORT_NOT_FOUND', 'Reporte no encontrado.'], ['REPORT_ALREADY_RESOLVED', 'El reporte ya está resuelto.']);
      if (reply.status === 200) {
        const report = reply.data as MessageReportResponse;
        // Cierra las alertas abiertas vinculadas, con el mismo motivo.
        for (const alert of store.messaging.alerts.filter(a => a.reportId === report.id && a.status === 'OPEN')) {
          Object.assign(alert, { status: 'RESOLVED', resolvedByUserId: report.resolvedByUserId, resolvedByName: report.resolvedByName, resolutionReason: report.resolutionReason, resolvedAt: report.resolvedAt });
        }
      }
      return reply;
    },
  },
  {
    method: 'GET', pattern: `${MODERATION}/alerts`, roles: ADMIN,
    handler: ({ store, query }) => {
      const paging = pageParams(query);
      const status = enumFilter<ModerationStatusApi>(query.status, MODERATION_STATUSES);
      const type = enumFilter<MessagingAlertTypeApi>(query.type, ALERT_TYPES);
      if (!paging || status === null || type === null) return invalid();
      const items = store.messaging.alerts.filter(a => (!status || a.status === status) && (!type || a.type === type)).sort(newestFirst);
      return ok(pageOf(items, paging.page, paging.size));
    },
  },
  {
    method: 'POST', pattern: `${MODERATION}/alerts/:id/resolve`, roles: ADMIN,
    handler: ({ store, params, body }) => {
      // Una MESSAGE_REPORTED sin reporte o mensaje asociado no se puede cerrar: 409 y la alerta queda abierta (BACK #199).
      const target = store.messaging.alerts.find(a => a.id === positiveInt(params.id));
      if (target?.status === 'OPEN' && target.type === 'MESSAGE_REPORTED' && (target.reportId === null || target.messageId === null)) {
        return fail(409, 'El mensaje reportado ya no está disponible.', 'ALERT_REPORT_NOT_AVAILABLE');
      }
      const reply = resolveInto(store, store.messaging.alerts, params.id, body, ['ALERT_NOT_FOUND', 'Alerta no encontrada.'], ['ALERT_ALREADY_RESOLVED', 'La alerta ya está resuelta.']);
      if (reply.status === 200) {
        const alert = reply.data as MessagingAlertResponse;
        // MESSAGE_REPORTED: cierra también su reporte abierto, con el mismo actor, motivo e instante.
        const report = alert.type === 'MESSAGE_REPORTED' ? store.messaging.reports.find(r => r.id === alert.reportId && r.status === 'OPEN') : undefined;
        if (report) Object.assign(report, { status: 'RESOLVED', resolvedByUserId: alert.resolvedByUserId, resolvedByName: alert.resolvedByName, resolutionReason: alert.resolutionReason, resolvedAt: alert.resolvedAt });
      }
      return reply;
    },
  },
  {
    method: 'POST', pattern: `${MODERATION}/conversations/:id/supervise`, roles: ADMIN,
    handler: ({ store, params, query, body }) => {
      const id = positiveInt(params.id);
      const paging = pageParams(query, 50);
      const reason = text(asObject(body).reason, REASON_MAX);
      if (id === null || !paging || reason === null) return invalid();
      const conversation = store.messaging.conversations.find(c => c.id === id);
      if (!conversation) return fail(404, 'Conversación no encontrada.', 'CONVERSATION_NOT_FOUND');
      // Cada página consultada queda auditada (CONVERSATION_SUPERVISED): la llamada no es idempotente.
      store.messaging.supervisions.push({ conversationId: id, reason, page: paging.page, size: paging.size });
      const items = store.messaging.messages.filter(x => x.conversationId === id)
        .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || b.id - a.id)
        .map(item => viewOf(store.messaging, item, undefined));
      return ok({ conversation, messages: pageOf(items, paging.page, paging.size) });
    },
  },
];

export const messagingRoutes: MockRoute[] = [
  ...moderationRoutes,
  {
    method: 'POST', pattern: '/v1/me/conversations', roles: INITIATORS,
    handler: ({ store, session, body }) => {
      const m = store.messaging;
      const input = asObject(body);
      const studentId = typeof input.studentId === 'number' ? positiveInt(String(input.studentId)) : null;
      if (studentId === null) return invalid();
      const subject = input.subject === undefined || input.subject === null || input.subject === '' ? null : text(input.subject, SUBJECT_MAX);
      if (input.subject !== undefined && input.subject !== null && input.subject !== '' && subject === null) return invalid();
      if (input.includeStudent !== undefined && typeof input.includeStudent !== 'boolean') return invalid();
      const includeStudent = input.includeStudent !== false;
      const initial = input.initialMessage === undefined || input.initialMessage === null ? null : text(input.initialMessage, CONTENT_MAX);
      if (input.initialMessage !== undefined && input.initialMessage !== null && initial === null) return invalid();

      const student = store.students.find(s => s.studentId === studentId);
      const isGuardian = session!.role === 'APODERADO';
      let teacherId: number;
      if (isGuardian) {
        if (typeof input.teacherId !== 'number' || positiveInt(String(input.teacherId)) === null) return invalid();
        if (!store.guardianStudentIds.includes(studentId)) return fail(403, 'No eres el apoderado principal de este alumno.', 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT');
        teacherId = input.teacherId;
      } else {
        const own = store.teachers.find(t => t.email === session!.email && t.active);
        if (!own) return fail(403, 'La cuenta no tiene un perfil docente activo.', 'TEACHER_CONTEXT_NOT_AVAILABLE');
        teacherId = own.id;
      }
      if (!student || student.studentStatus !== 'ACTIVE' || student.enrollmentStatus !== 'ACTIVE' || student.sectionId === null) {
        return fail(404, 'El alumno no tiene matrícula activa.', 'STUDENT_ENROLLMENT_NOT_AVAILABLE');
      }
      const teacher = store.teachers.find(t => t.id === teacherId);
      if (!teacher || !teacher.active) return fail(404, 'Docente no disponible.', 'TEACHER_NOT_AVAILABLE');
      if (!store.sectionCourses.some(sc => sc.active && sc.teacherId === teacherId && sc.sectionId === student.sectionId)) {
        return fail(403, 'El docente no tiene asignación en la sección del alumno.', 'TEACHER_NOT_ASSIGNED_TO_SECTION');
      }
      if (!teacher.accountActive) return fail(409, 'El docente no tiene cuenta activa.', 'TEACHER_ACCOUNT_UNAVAILABLE');
      if (!student.guardians.some(g => g.primary && g.active && g.accountUserId !== null)) return fail(409, 'El alumno no tiene apoderado principal con cuenta.', 'PRIMARY_GUARDIAN_UNAVAILABLE');
      const studentUser = STUDENT_ACCOUNTS[studentId];
      if (includeStudent && studentUser === undefined) return fail(409, 'El alumno no tiene cuenta activa.', 'STUDENT_ACCOUNT_UNAVAILABLE');
      if (initial !== null && !isWithinSendingHours(m.now())) return fail(409, 'Fuera del horario de envío.', 'MESSAGING_OUTSIDE_HOURS');
      const blockedInitial = initial === null ? undefined : blockingTerm(m, initial);
      if (blockedInitial) {
        recordBlocked(store, blockedInitial, userIdOf(session!.email)!, null);
        return fail(422, 'El mensaje contiene términos no permitidos.', 'MESSAGE_BLOCKED_BY_FILTER');
      }

      const joinedAt = store.now().toISOString();
      const participants: ConversationParticipantResponse[] = [
        { userId: teacherUserId(teacherId), role: 'DOCENTE', fullName: teacher.fullName, joinedAt },
        { userId: GUARDIAN_USER_ID, role: 'APODERADO', fullName: GUARDIAN_NAME, joinedAt },
        ...(includeStudent ? [{ userId: studentUser, role: 'ESTUDIANTE' as const, fullName: studentFullName(student), joinedAt }] : []),
      ];
      const conversation: ConversationSummaryResponse = {
        id: m.nextId(), subject, studentId, studentName: studentFullName(student), sectionId: student.sectionId, createdAt: joinedAt, lastMessageAt: null, participants,
      };
      m.conversations.push(conversation);
      if (initial !== null) {
        const sender = participants.find(p => p.userId === userIdOf(session!.email))!;
        appendMessage(store, conversation, sender, initial);
      }
      return ok(conversation, 201);
    },
  },
  {
    method: 'GET', pattern: '/v1/me/conversations', roles: SENDERS,
    handler: ({ store, session, query }) => {
      const paging = pageParams(query);
      if (!paging) return invalid();
      const uid = userIdOf(session!.email);
      const own = store.messaging.conversations.filter(c => c.participants.some(p => p.userId === uid))
        .sort((a, b) => lastActivity(b) - lastActivity(a) || b.id - a.id);
      return ok(pageOf(own, paging.page, paging.size));
    },
  },
  {
    method: 'GET', pattern: '/v1/me/conversations/:id', roles: SENDERS,
    handler: ({ store, session, params }) => {
      const found = ownConversation(store, params.id, session!.email);
      return isReply(found) ? found : ok(found);
    },
  },
  {
    method: 'GET', pattern: '/v1/me/conversations/:id/messages', roles: SENDERS,
    handler: ({ store, session, params, query }) => {
      const found = ownConversation(store, params.id, session!.email);
      if (isReply(found)) return found;
      const paging = pageParams(query);
      if (!paging) return invalid();
      const items = store.messaging.messages.filter(x => x.conversationId === found.id)
        .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || b.id - a.id);
      return ok(pageOf(items.map(item => viewOf(store.messaging, item, session!.email)), paging.page, paging.size));
    },
  },
  {
    method: 'POST', pattern: '/v1/me/conversations/:id/messages', roles: SENDERS,
    handler: ({ store, session, params, body }) => {
      const found = ownConversation(store, params.id, session!.email);
      if (isReply(found)) return found;
      const content = text(asObject(body).content, CONTENT_MAX);
      if (content === null) return invalid();
      if (!isWithinSendingHours(store.messaging.now())) return fail(409, 'Fuera del horario de envío.', 'MESSAGING_OUTSIDE_HOURS');
      const blocked = blockingTerm(store.messaging, content);
      if (blocked) {
        recordBlocked(store, blocked, userIdOf(session!.email)!, found.id);
        return fail(422, 'El mensaje contiene términos no permitidos.', 'MESSAGE_BLOCKED_BY_FILTER');
      }
      const sender = found.participants.find(p => p.userId === userIdOf(session!.email))!;
      return ok(viewOf(store.messaging, appendMessage(store, found, sender, content), session!.email), 201);
    },
  },
  {
    method: 'POST', pattern: '/v1/me/conversations/:id/messages/:messageId/reports', roles: SENDERS,
    handler: ({ store, session, params, body }) => {
      const found = ownConversation(store, params.id, session!.email);
      if (isReply(found)) return found;
      const messageId = positiveInt(params.messageId);
      const reason = text(asObject(body).reason, REASON_MAX);
      if (messageId === null || reason === null) return invalid();
      const message = store.messaging.messages.find(x => x.id === messageId && x.conversationId === found.id);
      if (!message) return fail(404, 'Mensaje no encontrado.', 'MESSAGE_NOT_FOUND');
      const m = store.messaging;
      const report: MessageReportResponse = {
        id: m.nextId(), messageId: message.id, conversationId: found.id, reportedByUserId: userIdOf(session!.email)!, reason, status: 'OPEN',
        createdAt: store.now().toISOString(), resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
        reporterName: participantOf(m, userIdOf(session!.email)!)?.fullName ?? null, reporterRole: participantOf(m, userIdOf(session!.email)!)?.role ?? null,
        resolvedByName: null, studentName: found.studentName,
      };
      m.reports.push(report);
      m.alerts.push({
        id: m.nextId(), type: 'MESSAGE_REPORTED', conversationId: found.id, messageId: message.id, reportId: report.id, userId: report.reportedByUserId, detail: reason,
        status: 'OPEN', createdAt: report.createdAt, resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
        userName: report.reporterName, userRole: report.reporterRole, resolvedByName: null, studentName: found.studentName,
      });
      return ok(report, 201);
    },
  },
  {
    method: 'GET', pattern: '/v1/guardian/students/:studentId/teachers', roles: GUARDIAN,
    handler: ({ store, params }) => {
      const studentId = positiveInt(params.studentId);
      if (studentId === null) return invalid();
      if (!store.guardianStudentIds.includes(studentId)) return fail(403, 'No eres el apoderado principal de este alumno.', 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT');
      const student = store.students.find(s => s.studentId === studentId);
      if (!student || student.studentStatus !== 'ACTIVE' || student.enrollmentStatus !== 'ACTIVE' || student.sectionId === null) {
        return fail(404, 'El alumno no tiene matrícula activa.', 'STUDENT_ENROLLMENT_NOT_AVAILABLE');
      }
      return ok(sectionTeachers(store, student.sectionId));
    },
  },
];
