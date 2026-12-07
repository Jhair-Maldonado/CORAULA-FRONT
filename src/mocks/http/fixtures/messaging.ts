// Rutas simuladas de la mensajería supervisada (FRONT #187): /v1/me/conversations y /v1/guardian/students/{id}/teachers.
// Réplica de MeConversationsController y MessagingConversationsService (origin/develop @ 94ff884): solo los participantes leen y escriben;
// un tercero recibe 403 CONVERSATION_ACCESS_DENIED y un id inexistente 404 CONVERSATION_NOT_FOUND; el envío solo corre de 08:00 a 18:00 (Lima)
// con 409 MESSAGING_OUTSIDE_HOURS; un término bloqueado responde 422 MESSAGE_BLOCKED_BY_FILTER y el mensaje no se guarda.
// Datos ficticios. La docente de la sesión es Rosa (201), el apoderado Elena (principal de 57, 58 y 61) y el alumno Ana (57).
//
// RELOJ: `store.messaging.now()` decide el horario. Por defecto devuelve las 10:00 de Lima del día de `store.now()`, así la vista es
// utilizable con `npm run dev:mock` a cualquier hora (la interfaz usa el mismo criterio en MOCK; ver `messagingClock`).
// Las pruebas lo sustituyen: `store.messaging.now = () => new Date('2026-11-02T23:30:00Z')` (18:30 en Lima).
import type { BackendRole } from '@/types';
import type { ConversationMessageResponse, ConversationParticipantResponse, ConversationSummaryResponse, MessagingRoleApi } from '@/types/messagingApi';
import { CONTENT_MAX, REASON_MAX, SUBJECT_MAX } from '@/types/messagingApi';
import { isWithinSendingHours } from '@/lib/messagingSchedule';
import { asObject, fail, ok, pageOf, pageParams, positiveInt, type MockReply, type MockRoute } from '../mockHttp';
import { limaDayOf, studentFullName, type MockStore } from './shared';

const HOUR_MS = 3_600_000;
const SENDERS: readonly BackendRole[] = ['DOCENTE', 'APODERADO', 'ESTUDIANTE'];
const INITIATORS: readonly BackendRole[] = ['DOCENTE', 'APODERADO'];
const GUARDIAN: readonly BackendRole[] = ['APODERADO'];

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
/** Término ficticio del filtro de palabras. */
export const MOCK_BLOCKED_TERM = 'palabraprueba';

export interface MockMessageReport { id: number; messageId: number; conversationId: number; reportedByUserId: number; reason: string; createdAt: string }

export interface MockMessaging {
  conversations: ConversationSummaryResponse[];
  /** Mensajes de todas las conversaciones, en orden de inserción. */
  messages: ConversationMessageResponse[];
  reports: MockMessageReport[];
  blockedTerms: string[];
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
  const msg = (conversationId: number, sender: ConversationParticipantResponse, content: string, hoursAgo: number): ConversationMessageResponse =>
    ({ id: nextId(), conversationId, senderUserId: sender.userId, senderName: sender.fullName, senderRole: sender.role, content, sentAt: at(hoursAgo), reportedOpen: false });
  const messages: ConversationMessageResponse[] = [
    msg(1, rosa(0), 'Buenos días. Recuerden practicar los ejercicios de fracciones de la página 24.', 52),
    msg(1, elena(0), 'Gracias, profesora. Ana los repasará esta tarde.', 50),
    msg(1, ana(0), 'Profesora, ¿los ejercicios 5 y 6 también son para mañana?', 4),
    msg(1, rosa(0), 'Sí, Ana. Los cuatro últimos son opcionales.', 3),
    msg(2, rosa(0), 'Buenas tardes. Quería comentarle que Sofía participó muy bien en la exposición.', 30),
    msg(2, elena(0), 'Muchas gracias por avisarme, profesora.', 26),
    msg(3, carlos(0), 'Recuerden traer el material del experimento el jueves.', 80),
    msg(3, elena(0), 'Entendido, profesor. Luis lo llevará.', 70),
  ];
  return { conversations, messages, reports: [], blockedTerms: [MOCK_BLOCKED_TERM], now: inHoursClock(storeNow), nextId };
}

/** Misma normalización del backend: minúsculas, sin tildes ni separadores. */
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s._-]+/g, '');
const isBlocked = (m: MockMessaging, text: string) => { const n = normalize(text); return m.blockedTerms.some(term => n.includes(normalize(term))); };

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

function appendMessage(store: MockStore, conversation: ConversationSummaryResponse, sender: ConversationParticipantResponse, content: string): ConversationMessageResponse {
  const m = store.messaging;
  const message: ConversationMessageResponse = {
    id: m.nextId(), conversationId: conversation.id, senderUserId: sender.userId, senderName: sender.fullName, senderRole: sender.role,
    content, sentAt: store.now().toISOString(), reportedOpen: false,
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

export const messagingRoutes: MockRoute[] = [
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
      if (initial !== null && isBlocked(m, initial)) return fail(422, 'El mensaje contiene términos no permitidos.', 'MESSAGE_BLOCKED_BY_FILTER');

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
      return ok(pageOf(items, paging.page, paging.size));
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
      if (isBlocked(store.messaging, content)) return fail(422, 'El mensaje contiene términos no permitidos.', 'MESSAGE_BLOCKED_BY_FILTER');
      const sender = found.participants.find(p => p.userId === userIdOf(session!.email))!;
      return ok(appendMessage(store, found, sender, content), 201);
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
      message.reportedOpen = true;
      const report: MockMessageReport = {
        id: store.messaging.nextId(), messageId, conversationId: found.id, reportedByUserId: userIdOf(session!.email)!, reason, createdAt: store.now().toISOString(),
      };
      store.messaging.reports.push(report);
      return ok({ ...report, status: 'OPEN', resolvedByUserId: null, resolutionReason: null, resolvedAt: null }, 201);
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
