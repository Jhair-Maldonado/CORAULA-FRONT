import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODERATION_FILTERS, REPORTED_MESSAGE_LABEL, statusOfFilter, toAlertRow, toAlertsPage, toReportRow, toReportsPage, toSupervisedThread, toTermRows,
} from '../src/adapters/managementMessagingAdapter';
import type { ConversationMessageResponse, ConversationSummaryResponse, MessageReportResponse, MessagingAlertResponse } from '../src/types/messagingApi';

// FRONT #188: del contrato de moderación al modelo de las vistas. Datos ficticios.
const report = (over: Partial<MessageReportResponse> = {}): MessageReportResponse => ({
  id: 7, messageId: 11, conversationId: 3, reportedByUserId: 961, reason: 'Lenguaje inapropiado', status: 'OPEN', createdAt: '2026-11-02T15:05:00Z',
  resolvedByUserId: null, resolutionReason: null, resolvedAt: null, ...over,
});
const alert = (over: Partial<MessagingAlertResponse> = {}): MessagingAlertResponse => ({
  id: 5, type: 'MESSAGE_REPORTED', conversationId: 3, messageId: 11, reportId: 7, userId: 961, detail: 'Lenguaje inapropiado', status: 'OPEN',
  createdAt: '2026-11-02T15:05:00Z', resolvedByUserId: null, resolutionReason: null, resolvedAt: null, ...over,
});
const conversation: ConversationSummaryResponse = {
  id: 3, subject: 'Experimento', studentId: 58, studentName: 'Luis Arias Demo', sectionId: 12, createdAt: '2026-11-01T14:00:00Z', lastMessageAt: null,
  participants: [
    { userId: 961, role: 'DOCENTE', fullName: 'Carlos Huamán Demo', joinedAt: '2026-11-01T14:00:00Z' },
    { userId: 970, role: 'APODERADO', fullName: 'Elena Arias Demo', joinedAt: '2026-11-01T14:00:00Z' },
  ],
};
const message = (id: number, sentAt: string, over: Partial<ConversationMessageResponse> = {}): ConversationMessageResponse => ({
  id, conversationId: 3, senderUserId: 970, senderName: 'Elena Arias Demo', senderRole: 'APODERADO', content: `Mensaje ${id}`, sentAt, reportedByMe: false, ...over,
});
const dump = (value: unknown) => JSON.stringify(value);

test('reporte abierto: fecha es-PE de Lima, estado traducido, acción «Resolver reporte» y sin resolución', () => {
  const row = toReportRow(report());
  assert.equal(row.dateLabel, '02/11/2026 10:05');
  assert.equal(row.reason, 'Lenguaje inapropiado');
  assert.equal(row.statusLabel, 'Abierto');
  assert.equal(row.resolved, false);
  assert.equal(row.resolutionLabel, null);
  assert.deepEqual(row.resolveAction, { kind: 'report', targetId: 7, label: 'Resolver reporte' });
  assert.equal(row.conversationId, 3);
  assert.equal(row.messageId, 11);
});

test('reporte resuelto: muestra motivo y fecha de resolución y ya no ofrece resolver', () => {
  const row = toReportRow(report({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Se conversó con las partes.', resolvedAt: '2026-11-03T20:30:00Z' }));
  assert.equal(row.statusLabel, 'Resuelto');
  assert.equal(row.resolved, true);
  assert.equal(row.resolutionLabel, 'Resuelto el 03/11/2026 15:30. Motivo: Se conversó con las partes.');
  assert.equal(row.resolveAction, null);
  const bare = toReportRow(report({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: null, resolvedAt: null }));
  assert.equal(bare.resolutionLabel, 'Resuelto.');
});

test('alerta de mensaje reportado: tipo traducido, «Resolver reporte» sobre el reporte vinculado (D2) y puede supervisarse', () => {
  const row = toAlertRow(alert());
  assert.equal(row.typeLabel, 'Mensaje reportado');
  assert.equal(row.detail, 'Lenguaje inapropiado');
  assert.deepEqual(row.resolveAction, { kind: 'report', targetId: 7, label: 'Resolver reporte' });
  assert.equal(row.canSupervise, true);
  assert.equal(row.conversationId, 3);
  assert.equal(row.messageId, 11);
});

test('alerta de término bloqueado: «Resolver alerta» sobre sí misma; sin conversación no se puede supervisar', () => {
  const row = toAlertRow(alert({ type: 'BLOCKED_TERM', conversationId: null, messageId: null, reportId: null, detail: 'Intento de envío bloqueado por término filtrado: x' }));
  assert.equal(row.typeLabel, 'Término bloqueado');
  assert.deepEqual(row.resolveAction, { kind: 'alert', targetId: 5, label: 'Resolver alerta' });
  assert.equal(row.canSupervise, false);
  assert.equal(row.conversationId, null);
  const withConversation = toAlertRow(alert({ type: 'BLOCKED_TERM', conversationId: 1, messageId: null, reportId: null }));
  assert.equal(withConversation.canSupervise, true);
});

test('alerta MESSAGE_REPORTED huérfana: abierta ofrece «Resolver alerta»; resuelta no ofrece nada; sin conversación no se supervisa', () => {
  const open = toAlertRow(alert({ reportId: null, messageId: null }));
  assert.deepEqual(open.resolveAction, { kind: 'alert', targetId: 5, label: 'Resolver alerta' });
  assert.equal(open.canSupervise, true);
  const resolved = toAlertRow(alert({ reportId: null, messageId: null, conversationId: null, status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Revisado', resolvedAt: '2026-11-03T15:00:00Z' }));
  assert.equal(resolved.resolveAction, null);
  assert.equal(resolved.canSupervise, false);
  assert.equal(resolved.messageId, null);
});

test('alerta resuelta: sin acción de resolver y con su resolución', () => {
  const row = toAlertRow(alert({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Revisado', resolvedAt: '2026-11-03T15:00:00Z' }));
  assert.equal(row.statusLabel, 'Resuelto');
  assert.equal(row.resolveAction, null);
  assert.equal(row.resolutionLabel, 'Resuelto el 03/11/2026 10:00. Motivo: Revisado');
});

test('las filas no exponen ids de usuario, enums crudos ni fechas ISO en lo que se muestra', () => {
  const rows = [toReportRow(report()), toAlertRow(alert()), toAlertRow(alert({ type: 'BLOCKED_TERM', status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'x', resolvedAt: '2026-11-03T15:00:00Z', conversationId: null, messageId: null, reportId: null }))];
  for (const row of rows) {
    const visible = [row.dateLabel, row.statusLabel, row.resolutionLabel ?? '', 'typeLabel' in row ? row.typeLabel : '', 'detail' in row ? row.detail : row.reason].join(' | ');
    for (const forbidden of ['OPEN', 'RESOLVED', 'BLOCKED_TERM', 'MESSAGE_REPORTED']) assert.ok(!visible.includes(forbidden), forbidden);
    assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(visible), 'sin fechas ISO');
    assert.ok(!('reportedByUserId' in row) && !('userId' in row), 'sin ids de usuario');
    assert.ok(!dump(row).includes('961'), 'el id del denunciante no viaja al modelo de la vista');
  }
});

test('páginas de filas conservan los totales y términos con su fecha', () => {
  const page = toReportsPage({ content: [report(), report({ id: 8 })], page: 1, size: 20, totalElements: 22, totalPages: 2 });
  assert.deepEqual([page.page, page.totalPages, page.totalElements, page.rows.length], [1, 2, 22, 2]);
  assert.equal(toAlertsPage({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }).rows.length, 0);
  const terms = toTermRows([{ id: 1, term: 'Palabra', normalizedTerm: 'palabra', active: true, createdByUserId: 900, createdAt: '2026-11-01T15:00:00Z' }]);
  assert.deepEqual(terms, [{ id: 1, term: 'Palabra', dateLabel: '01/11/2026 10:00' }]);
});

test('filtros: «Abiertos», «Resueltos» y «Todos»; «Todos» no envía status', () => {
  assert.deepEqual(MODERATION_FILTERS.map(f => f.label), ['Abiertos', 'Resueltos', 'Todos']);
  assert.equal(statusOfFilter('OPEN'), 'OPEN');
  assert.equal(statusOfFilter('RESOLVED'), 'RESOLVED');
  assert.equal(statusOfFilter('ALL'), undefined);
});

test('lectura supervisada: orden ascendente, participantes con rol, nadie es «mío» y el mensaje reportado va resaltado con texto', () => {
  const messages = [message(13, '2026-11-02T15:10:00Z'), message(11, '2026-11-02T15:00:00Z'), message(12, '2026-11-02T15:05:00Z', { senderRole: 'DOCENTE', senderName: 'Carlos Huamán Demo' })];
  const thread = toSupervisedThread(conversation, messages, 12);
  assert.deepEqual(thread.messages.map(m => m.id), [11, 12, 13]);
  assert.deepEqual(thread.messages.map(m => m.highlighted), [false, true, false]);
  assert.equal(thread.messages[1].highlightLabel, REPORTED_MESSAGE_LABEL);
  assert.equal(thread.messages[0].highlightLabel, '');
  assert.equal(thread.highlightMissing, false);
  assert.ok(thread.messages.every(m => m.mine === false));
  assert.equal(thread.header.title, 'Experimento');
  assert.equal(thread.header.participantsLabel, 'Carlos Huamán Demo (Docente) · Elena Arias Demo (Apoderado)');
  assert.equal(thread.messages[0].roleLabel, 'Apoderado');
  assert.equal(thread.messages[0].timeLabel, '02/11/2026 10:00');
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(dump(thread.messages.map(m => m.timeLabel))));
});

test('lectura supervisada: avisa si el mensaje reportado no está cargado y no resalta nada sin mensaje objetivo', () => {
  const messages = [message(13, '2026-11-02T15:10:00Z')];
  const missing = toSupervisedThread(conversation, messages, 99);
  assert.equal(missing.highlightMissing, true);
  assert.ok(missing.messages.every(m => !m.highlighted));
  const none = toSupervisedThread(conversation, messages, null);
  assert.equal(none.highlightMissing, false);
  assert.ok(none.messages.every(m => !m.highlighted));
  assert.equal(toSupervisedThread(conversation, [], 5).highlightMissing, true);
});
