import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_MAX, CONVERSATION_FILTERS, NO_ACTIVITY, REASON_MAX, ROLE_LABELS, SUBJECT_MAX, filterConversationRows, initialsOf, messagingRoleOf, toConversationRow, toConversationRows,
  toCourseOptions, toCourseStudentOptions, toMessageView, toStudentOptions, toTeacherOptions, toThreadHeader, toThreadMessages,
} from '../src/adapters/messagingAdapter';
import type { ConversationMessageResponse, ConversationSummaryResponse } from '../src/types/messagingApi';

// FRONT #187: adapter de la mensajería. Datos ficticios.
const conversation = (over: Partial<ConversationSummaryResponse> = {}): ConversationSummaryResponse => ({
  id: 5, subject: 'Tarea de fracciones', studentId: 57, studentName: 'Ana Arias Demo', sectionId: 10,
  createdAt: '2026-11-01T14:00:00Z', lastMessageAt: '2026-11-02T15:05:00Z',
  participants: [
    { userId: 960, role: 'DOCENTE', fullName: 'Rosa Quispe Demo', joinedAt: '2026-11-01T14:00:00Z' },
    { userId: 970, role: 'APODERADO', fullName: 'Elena Arias Demo', joinedAt: '2026-11-01T14:00:00Z' },
    { userId: 980, role: 'ESTUDIANTE', fullName: 'Ana Arias Demo', joinedAt: '2026-11-01T14:00:00Z' },
  ],
  ...over,
});
const message = (id: number, sentAt: string, over: Partial<ConversationMessageResponse> = {}): ConversationMessageResponse => ({
  id, conversationId: 5, senderUserId: 960, senderName: 'Rosa Quispe Demo', senderRole: 'DOCENTE', content: `Mensaje ${id}`, sentAt, reportedByMe: false, ...over,
});

test('fila completa: título del asunto, otros participantes con rol, fecha es-PE de Lima y tipo con alumno', () => {
  const row = toConversationRow(conversation(), 'DOCENTE');
  assert.equal(row.title, 'Tarea de fracciones');
  assert.equal(row.studentName, 'Ana Arias Demo');
  assert.equal(row.othersLabel, 'Elena Arias Demo (Apoderado) · Ana Arias Demo (Alumno)');
  assert.equal(row.kind, 'WITH_STUDENT');
  assert.equal(row.kindLabel, 'Con alumno');
  assert.equal(row.activityLabel, '02/11/2026 10:05');
  assert.equal(row.avatarName, 'Elena Arias Demo');
  const dump = JSON.stringify(row);
  for (const forbidden of ['DOCENTE', 'APODERADO', 'ESTUDIANTE', '2026-11-02T', 'Z"']) assert.ok(!dump.includes(forbidden), forbidden);
});

test('fila con nulos: sin asunto usa el alumno, sin mensajes lo dice y sin alumno es solo apoderado', () => {
  const row = toConversationRow(conversation({
    subject: null, lastMessageAt: null,
    participants: conversation().participants.filter(p => p.role !== 'ESTUDIANTE'),
  }), 'APODERADO');
  assert.equal(row.title, 'Ana Arias Demo');
  assert.equal(row.activityLabel, NO_ACTIVITY);
  assert.equal(row.kind, 'GUARDIAN_ONLY');
  assert.equal(row.kindLabel, 'Solo apoderado');
  assert.equal(row.othersLabel, 'Rosa Quispe Demo (Docente)');
  assert.equal(toConversationRow(conversation({ subject: '   ' }), null).title, 'Ana Arias Demo');
});

test('filtro D3 derivado de los participantes y búsqueda por texto', () => {
  const rows = toConversationRows([
    conversation({ id: 1 }),
    conversation({ id: 2, subject: null, studentName: 'Sofía Arias Demo', participants: conversation().participants.filter(p => p.role !== 'ESTUDIANTE') }),
  ], 'DOCENTE');
  assert.deepEqual(CONVERSATION_FILTERS.map(f => f.label), ['Todas', 'Con alumno', 'Solo apoderado']);
  assert.deepEqual(filterConversationRows(rows, 'ALL', '').map(r => r.id), [1, 2]);
  assert.deepEqual(filterConversationRows(rows, 'WITH_STUDENT', '').map(r => r.id), [1]);
  assert.deepEqual(filterConversationRows(rows, 'GUARDIAN_ONLY', '').map(r => r.id), [2]);
  assert.deepEqual(filterConversationRows(rows, 'ALL', ' sofía ').map(r => r.id), [2]);
  assert.deepEqual(filterConversationRows(rows, 'GUARDIAN_ONLY', 'fracciones').map(r => r.id), []);
});

test('esMio se decide por el rol del emisor y el rol de la sesión', () => {
  const docente = message(1, '2026-11-02T15:00:00Z');
  assert.equal(toMessageView(docente, 'DOCENTE').mine, true);
  assert.equal(toMessageView(docente, 'APODERADO').mine, false);
  assert.equal(toMessageView(docente, 'ESTUDIANTE').mine, false);
  assert.equal(toMessageView(docente, null).mine, false);
  assert.equal(toMessageView(message(2, '2026-11-02T15:00:00Z', { senderRole: 'ESTUDIANTE' }), 'ESTUDIANTE').mine, true);
});

test('mensaje: rol traducido, fecha es-PE y sin ids ni ISO; «reportado» solo si lo reportó el usuario de la sesión', () => {
  const other = message(7, '2026-11-02T15:05:00Z', { senderRole: 'APODERADO', senderName: 'Elena Arias Demo' });
  const view = toMessageView(other, 'DOCENTE');
  assert.equal(view.roleLabel, 'Apoderado');
  assert.equal(view.timeLabel, '02/11/2026 10:05');
  // SECURITY: un mensaje sin reportedByMe no aparece como reportado (no se deduce al denunciante).
  assert.equal(view.reported, false);
  assert.equal(toMessageView(other, 'DOCENTE', new Set([7])).reported, true);
  assert.equal(toMessageView(other, 'DOCENTE', new Set([8])).reported, false);
  assert.equal(toThreadMessages([other], 'DOCENTE', new Set([7]))[0].reported, true);
  assert.ok(!('reportedOpen' in view) && !('reportedByMe' in view));
  assert.equal(view.text, 'Mensaje 7');
  const dump = JSON.stringify({ ...view, id: undefined });
  for (const forbidden of ['APODERADO', '2026-11-02T', 'Z"']) assert.ok(!dump.includes(forbidden), forbidden);
});

test('un rol de emisor desconocido no rompe el mensaje: sin etiqueta de rol y nunca «mío»', () => {
  const view = toMessageView(message(3, '2026-11-02T15:00:00Z', { senderRole: null }), 'DOCENTE');
  assert.equal(view.roleLabel, '');
  assert.equal(view.mine, false);
  assert.equal(toMessageView(message(3, '2026-11-02T15:00:00Z', { senderRole: null }), null).mine, false);
});

// DECISION(#187): fija el supuesto «un participante por rol». Si el backend admitiera dos docentes o dos apoderados en una
// misma conversación, esMio los confundiría. Fija el comportamiento actual (un participante por rol); si esMio pasa a
// comparar por usuario, esta prueba debe actualizarse.
test('supuesto de esMio: dos emisores del mismo rol se tratan como «míos» (un participante por rol)', () => {
  const mine = toMessageView(message(1, '2026-11-02T15:00:00Z', { senderUserId: 960 }), 'DOCENTE');
  const colleague = toMessageView(message(2, '2026-11-02T15:01:00Z', { senderUserId: 961, senderName: 'Carlos Huamán Demo' }), 'DOCENTE');
  assert.equal(mine.mine, true);
  assert.equal(colleague.mine, true, 'el rol decide; un segundo docente en la conversación aparecería como propio');
  const participantsByRole = conversation().participants.map(p => p.role);
  assert.equal(new Set(participantsByRole).size, participantsByRole.length, 'las conversaciones de prueba tienen un participante por rol');
});

test('sin asunto ni nombre de alumno el título es neutro', () => {
  assert.equal(toConversationRow(conversation({ subject: null, studentName: '' }), 'DOCENTE').title, 'Conversación sin título');
  assert.equal(toConversationRow(conversation({ subject: '  ', studentName: 'Ana Arias Demo' }), 'DOCENTE').title, 'Ana Arias Demo');
});

test('CONTENT_MAX, SUBJECT_MAX y REASON_MAX se reexportan desde el adapter', () => {
  assert.equal(CONTENT_MAX, 2000);
  assert.equal(SUBJECT_MAX, 150);
  assert.equal(REASON_MAX, 500);
});

test('el hilo se ordena de forma ascendente aunque el backend lo entregue del más reciente al más antiguo', () => {
  const desc = [message(3, '2026-11-02T15:30:00Z'), message(2, '2026-11-02T15:30:00Z'), message(1, '2026-11-02T14:00:00Z')];
  assert.deepEqual(toThreadMessages(desc, 'DOCENTE').map(m => m.id), [1, 2, 3]);
  assert.deepEqual(toThreadMessages([], 'DOCENTE'), []);
});

test('encabezado del hilo y rótulos de rol', () => {
  const header = toThreadHeader(conversation());
  assert.equal(header.title, 'Tarea de fracciones');
  assert.equal(header.studentName, 'Ana Arias Demo');
  assert.equal(header.kindLabel, 'Con alumno');
  assert.deepEqual(ROLE_LABELS, { DOCENTE: 'Docente', APODERADO: 'Apoderado', ESTUDIANTE: 'Alumno' });
});

test('rol de mensajería de la sesión: solo docente, apoderado y estudiante', () => {
  assert.equal(messagingRoleOf('DOCENTE'), 'DOCENTE');
  assert.equal(messagingRoleOf('ESTUDIANTE'), 'ESTUDIANTE');
  assert.equal(messagingRoleOf('ADMINISTRADOR'), null);
  assert.equal(messagingRoleOf(null), null);
  assert.equal(messagingRoleOf(undefined), null);
});

test('iniciales', () => {
  assert.equal(initialsOf('Elena Arias Demo'), 'EA');
  assert.equal(initialsOf('elena'), 'E');
  assert.equal(initialsOf('  '), '?');
});

test('opciones de docentes, hijos, cursos y alumnos sin ids a la vista', () => {
  assert.deepEqual(toTeacherOptions([
    { teacherId: 201, fullName: 'Rosa Quispe Demo', courses: ['Comunicación', 'Matemática'] },
    { teacherId: 202, fullName: 'Carlos Huamán Demo', courses: [] },
  ]), [
    { value: '201', label: 'Rosa Quispe Demo — Comunicación, Matemática' },
    { value: '202', label: 'Carlos Huamán Demo' },
  ]);
  assert.deepEqual(toTeacherOptions([]), []);
  assert.deepEqual(toStudentOptions([{ id: '57', nombreCompleto: 'Ana Arias Demo' }]), [{ value: '57', label: 'Ana Arias Demo' }]);
  assert.deepEqual(toCourseOptions([{ sectionCourseId: 301, name: 'Matemática', level: 'PRIMARY', grade: 5, sectionName: 'A' }]), [{ value: '301', label: 'Matemática — Primaria 5° A' }]);
  assert.deepEqual(toCourseStudentOptions([
    { studentId: 57, fullName: 'Ana Arias Demo', studentCode: 'C26000057' }, { studentId: 59, fullName: 'María Torres Demo', studentCode: null },
  ]), [{ value: '57', label: 'Ana Arias Demo (C26000057)' }, { value: '59', label: 'María Torres Demo' }]);
});

test('mensaje: reportedByMe del backend marca «reportado» sin necesitar el Set local, y el Set local sigue como respaldo', () => {
  const mine = message(9, '2026-11-02T15:10:00Z', { reportedByMe: true, senderRole: 'APODERADO' });
  assert.equal(toMessageView(mine, 'DOCENTE').reported, true);
  assert.equal(toThreadMessages([mine], 'DOCENTE')[0].reported, true);
  const other = message(10, '2026-11-02T15:11:00Z', { reportedByMe: false });
  assert.equal(toMessageView(other, 'DOCENTE').reported, false);
  assert.equal(toMessageView(other, 'DOCENTE', new Set([10])).reported, true);
});
