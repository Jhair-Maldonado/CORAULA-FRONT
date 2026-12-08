/**
 * Mensajería supervisada (FRONT #187): del contrato de `/v1/me/conversations` al modelo de las vistas.
 * Funciones puras. Ningún campo visible expone ids, enums crudos ni fechas ISO (R8): fechas es-PE en America/Lima y roles traducidos.
 */
import { formatLimaDateTime } from '@/services/padres/guardianIncidentsService';
import { CONTENT_MAX, MESSAGING_ROLES, REASON_MAX, SUBJECT_MAX } from '@/types/messagingApi';
import type {
  ConversationMessageResponse, ConversationSummaryResponse, GuardianStudentTeacherResponse, MessagingRoleApi,
} from '@/types/messagingApi';

/** Largos máximos de mensaje, asunto y motivo; las vistas los toman de aquí y no del tipo del contrato (R2). */
export { CONTENT_MAX, REASON_MAX, SUBJECT_MAX };

/** Título neutro cuando la conversación no trae asunto ni nombre de alumno. */
export const UNTITLED_CONVERSATION = 'Conversación sin título';

export const ROLE_LABELS: Record<MessagingRoleApi, string> = { DOCENTE: 'Docente', APODERADO: 'Apoderado', ESTUDIANTE: 'Alumno' };

/** Filtro de la lista del docente (D3): derivado de los participantes, sin pestañas. */
export type ConversationFilter = 'ALL' | 'WITH_STUDENT' | 'GUARDIAN_ONLY';

export const CONVERSATION_FILTERS: ReadonlyArray<{ value: ConversationFilter; label: string }> = [
  { value: 'ALL', label: 'Todas' },
  { value: 'WITH_STUDENT', label: 'Con alumno' },
  { value: 'GUARDIAN_ONLY', label: 'Solo apoderado' },
];

export const KIND_LABELS = { WITH_STUDENT: 'Con alumno', GUARDIAN_ONLY: 'Solo apoderado' } as const;
export const NO_ACTIVITY = 'Sin mensajes todavía';

/** Rol de mensajería de la sesión, o null si el rol del usuario no participa en la mensajería. */
export function messagingRoleOf(role: string | null | undefined): MessagingRoleApi | null {
  return MESSAGING_ROLES.find(candidate => candidate === role) ?? null;
}

/** Iniciales de un nombre (máximo dos letras). */
export function initialsOf(name: string): string {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '');
  return letters.join('') || '?';
}

/** Fila de la lista de conversaciones. */
export interface ConversationRow {
  id: number;
  studentId: number;
  /** El asunto, o el nombre del alumno si no hay asunto. */
  title: string;
  /** Alumno sobre el que trata la conversación. */
  studentName: string;
  /** Los demás participantes con su rol: «Elena Arias (Apoderado)». */
  othersLabel: string;
  /** Nombre de la contraparte principal para el avatar. */
  avatarName: string;
  kind: 'WITH_STUDENT' | 'GUARDIAN_ONLY';
  kindLabel: string;
  /** Última actividad (o creación) con fecha y hora de Lima. */
  activityLabel: string;
  /** Texto de búsqueda en minúsculas. */
  searchText: string;
}

/** Fila de la lista para el rol de la sesión. `sessionRole` nulo muestra a todos los participantes. */
export function toConversationRow(conversation: ConversationSummaryResponse, sessionRole: MessagingRoleApi | null): ConversationRow {
  const others = conversation.participants.filter(p => p.role !== sessionRole);
  const kind = conversation.participants.some(p => p.role === 'ESTUDIANTE') ? 'WITH_STUDENT' : 'GUARDIAN_ONLY';
  const title = conversation.subject?.trim() || conversation.studentName?.trim() || UNTITLED_CONVERSATION;
  const othersLabel = others.map(p => `${p.fullName} (${ROLE_LABELS[p.role]})`).join(' · ');
  const activity = conversation.lastMessageAt ? formatLimaDateTime(conversation.lastMessageAt) : NO_ACTIVITY;
  return {
    id: conversation.id,
    studentId: conversation.studentId,
    title,
    studentName: conversation.studentName,
    othersLabel,
    avatarName: others[0]?.fullName ?? conversation.studentName,
    kind,
    kindLabel: KIND_LABELS[kind],
    activityLabel: activity,
    searchText: `${title} ${conversation.studentName} ${othersLabel}`.toLowerCase(),
  };
}

export function toConversationRows(conversations: readonly ConversationSummaryResponse[], sessionRole: MessagingRoleApi | null): ConversationRow[] {
  return conversations.map(conversation => toConversationRow(conversation, sessionRole));
}

/** Aplica el filtro D3 y la búsqueda por texto. */
export function filterConversationRows(rows: readonly ConversationRow[], filter: ConversationFilter, search: string): ConversationRow[] {
  const term = search.trim().toLowerCase();
  return rows.filter(row => (filter === 'ALL' || row.kind === filter) && (!term || row.searchText.includes(term)));
}

/** Encabezado del hilo. */
export interface ThreadHeader {
  title: string;
  studentName: string;
  participantsLabel: string;
  kindLabel: string;
}

export function toThreadHeader(conversation: ConversationSummaryResponse): ThreadHeader {
  const row = toConversationRow(conversation, null);
  return { title: row.title, studentName: conversation.studentName, participantsLabel: row.othersLabel, kindLabel: row.kindLabel };
}

/** Mensaje listo para pintar. */
export interface MessageView {
  id: number;
  senderName: string;
  /** Rol traducido; vacío si el backend envió un rol desconocido. */
  roleLabel: string;
  text: string;
  timeLabel: string;
  /** Mensaje del usuario de la sesión. */
  mine: boolean;
  /** Lo reportó el usuario de la sesión en esta sesión del navegador: el botón queda como «Reportado». */
  reported: boolean;
}

const NONE: ReadonlySet<number> = new Set();

// DECISION(#187): cada conversación tiene a lo sumo un participante por rol (un docente, un apoderado principal y un alumno),
// así que «mío» se decide por el rol del emisor y no por un identificador de usuario que la sesión no expone.
// SECURITY: `reportedOpen` del backend NO entra al modelo: es true cuando cualquier participante reportó y permitiría deducir al
// denunciante. «Reportado» sale de `reportedByMe` (reporte abierto del propio usuario, BACK #196; false si el backend aún no lo envía)
// o del Set local de ids confirmados por el 201 del POST en esta sesión, que sigue como respaldo.
export function toMessageView(message: ConversationMessageResponse, sessionRole: MessagingRoleApi | null, reportedByMe: ReadonlySet<number> = NONE): MessageView {
  const role = message.senderRole;
  return {
    id: message.id,
    senderName: message.senderName,
    roleLabel: role ? ROLE_LABELS[role] : '',
    text: message.content,
    timeLabel: formatLimaDateTime(message.sentAt),
    mine: role !== null && sessionRole !== null && role === sessionRole,
    reported: message.reportedByMe || reportedByMe.has(message.id),
  };
}

/** El backend entrega del más reciente al más antiguo; el hilo se pinta en orden ascendente. */
export function toThreadMessages(messages: readonly ConversationMessageResponse[], sessionRole: MessagingRoleApi | null, reportedByMe: ReadonlySet<number> = NONE): MessageView[] {
  return [...messages]
    .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id - b.id)
    .map(message => toMessageView(message, sessionRole, reportedByMe));
}

/** Opciones del selector de docentes: «Nombre — Curso1, Curso2». */
export function toTeacherOptions(teachers: readonly GuardianStudentTeacherResponse[]): Array<{ value: string; label: string }> {
  return teachers.map(teacher => ({
    value: String(teacher.teacherId),
    label: teacher.courses.length > 0 ? `${teacher.fullName} — ${teacher.courses.join(', ')}` : teacher.fullName,
  }));
}

export interface Option { value: string; label: string }

/** Hijos del apoderado (`GET /v1/guardian/students`) como opciones: «Ana Arias Demo». */
export function toStudentOptions(students: ReadonlyArray<{ id: string; nombreCompleto: string }>): Option[] {
  return students.map(student => ({ value: student.id, label: student.nombreCompleto }));
}

/** Cursos del docente como opciones: «Matemática — Primaria 5° A». */
export function toCourseOptions(courses: ReadonlyArray<{ sectionCourseId: number; name: string; level: 'PRIMARY' | 'SECONDARY'; grade: number; sectionName: string }>): Option[] {
  return courses.map(course => ({
    value: String(course.sectionCourseId),
    label: `${course.name} — ${course.level === 'PRIMARY' ? 'Primaria' : 'Secundaria'} ${course.grade}° ${course.sectionName}`,
  }));
}

/** Alumnos de un curso como opciones: «Ana Arias Demo (C26000057)». */
export function toCourseStudentOptions(students: ReadonlyArray<{ studentId: number; fullName: string; studentCode: string | null }>): Option[] {
  return students.map(student => ({ value: String(student.studentId), label: student.studentCode ? `${student.fullName} (${student.studentCode})` : student.fullName }));
}
