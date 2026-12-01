import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatNotificationDate, toNotificationItem, toNotificationsPageView, unreadBadge, NO_DATE_LABEL, UNKNOWN_TYPE_LABEL,
} from '../src/adapters/notificationsAdapter';
import type { NotificationResponse } from '../src/types/notificationsApi';

// FRONT #185 (RFC-026): adapter de la bandeja. Datos ficticios; la hora actual se inyecta.
const NOW = new Date('2026-11-02T15:00:00Z'); // lunes 2 de noviembre de 2026, 10:00 en Lima

const notification = (over: Partial<NotificationResponse> = {}): NotificationResponse => ({
  id: '7a110000-0000-4000-8000-000100000001', type: 'ATTENDANCE_RECORDED', priority: 'HIGH', title: 'Asistencia registrada',
  body: 'Hay una nueva notificación disponible. Ingresa a CORAULA para consultarla.', createdAt: '2026-11-02T13:00:00Z', readAt: null,
  resource: { type: 'ATTENDANCE', id: 9001 }, ...over,
});

test('adapter: notificación completa con etiqueta, icono, tono y fecha de Lima, sin ids ni enums', () => {
  const item = toNotificationItem(notification({ readAt: '2026-11-02T13:30:00Z' }), NOW);
  assert.equal(item.typeLabel, 'Asistencia');
  assert.equal(item.icon, 'attendance');
  assert.equal(item.tone, 'high');
  assert.equal(item.priorityLabel, 'Importante');
  assert.equal(item.read, true);
  assert.equal(item.title, 'Asistencia registrada');
  assert.match(item.dateLabel, /^Hoy, 08:00\s+a\.\s*m\./);
  assert.equal(item.dateTime, '2026-11-02T13:00:00Z');
  for (const shown of [item.typeLabel, item.priorityLabel!, item.dateLabel]) {
    assert.ok(!/T\d\d:\d\d|\d{4}-\d\d-\d\d|[A-Z]+_[A-Z_]+/.test(shown), shown);
  }
});

test('adapter: cada tipo conocido tiene etiqueta propia', () => {
  const expected: Record<string, string> = {
    ACTIVITY_PUBLISHED: 'Actividad', MATERIAL_PUBLISHED: 'Material', ATTENDANCE_RECORDED: 'Asistencia', INCIDENT_REGISTERED: 'Incidencia',
    JUSTIFICATION_DECIDED: 'Justificación', GRADE_DEADLINE_APPROACHING: 'Plazo de notas', BIMESTER_REPORT_PUBLISHED: 'Libreta',
    GRADUATION: 'Egreso', EARLY_WARNING_DETECTED: 'Alerta académica', SECURITY_ALERT: 'Seguridad',
  };
  for (const [type, label] of Object.entries(expected)) assert.equal(toNotificationItem(notification({ type }), NOW).typeLabel, label, type);
});

test('adapter: readAt y resource nulos no inventan nada; el aviso queda sin leer', () => {
  const item = toNotificationItem(notification({ readAt: null, resource: null }), NOW);
  assert.equal(item.read, false);
  assert.ok(!('resource' in item));
});

test('adapter: tipo y prioridad desconocidos usan «Aviso» y el tono bajo', () => {
  const item = toNotificationItem(notification({ type: 'TIPO_FUTURO', priority: 'PRIORIDAD_FUTURA' }), NOW);
  assert.equal(item.typeLabel, UNKNOWN_TYPE_LABEL);
  assert.equal(UNKNOWN_TYPE_LABEL, 'Aviso');
  assert.equal(item.icon, 'generic');
  assert.equal(item.tone, 'low');
  assert.equal(item.priorityLabel, null);
});

test('adapter: la prioridad se traduce a tono y a una etiqueta de texto solo desde HIGH', () => {
  const by = (priority: string) => toNotificationItem(notification({ priority }), NOW);
  assert.deepEqual([by('LOW').tone, by('LOW').priorityLabel], ['low', null]);
  assert.deepEqual([by('MEDIUM').tone, by('MEDIUM').priorityLabel], ['medium', null]);
  assert.deepEqual([by('HIGH').tone, by('HIGH').priorityLabel], ['high', 'Importante']);
  assert.deepEqual([by('EMERGENCY').tone, by('EMERGENCY').priorityLabel], ['emergency', 'Urgente']);
});

test('fecha: relativa si es reciente y es-PE en America/Lima si no', () => {
  assert.equal(formatNotificationDate('2026-11-02T14:59:40Z', NOW), 'Hace un momento');
  assert.equal(formatNotificationDate('2026-11-02T14:30:00Z', NOW), 'Hace 30 min');
  assert.match(formatNotificationDate('2026-11-01T21:15:00Z', NOW), /^Ayer, 04:15\s+p\.\s*m\./);
  assert.match(formatNotificationDate('2026-10-12T15:00:00Z', NOW), /^12 oct\.? 2026, 10:00\s+a\.\s*m\./);
  // 22:00 en Lima del día 2 es ya el día 3 en UTC: «Ayer» respecto de las 01:00 de Lima del día 3.
  assert.match(formatNotificationDate('2026-11-03T03:00:00Z', new Date('2026-11-03T06:00:00Z')), /^Ayer, 10:00\s+p\.\s*m\./);
});

test('fecha: vacía o inválida no muestra el valor crudo, y una futura no se presenta como reciente', () => {
  for (const value of ['', null, undefined, 'no-es-fecha']) assert.equal(formatNotificationDate(value as string, NOW), NO_DATE_LABEL);
  assert.equal(toNotificationItem(notification({ createdAt: 'no-es-fecha' }), NOW).dateTime, null);
  assert.doesNotMatch(formatNotificationDate('2026-11-05T15:00:00Z', NOW), /Hace/);
});

test('página: convierte el contenido y tolera una página sin campos', () => {
  const view = toNotificationsPageView({ content: [notification()], page: 1, size: 20, totalElements: 21, totalPages: 2 }, NOW);
  assert.equal(view.items.length, 1);
  assert.deepEqual([view.page, view.totalElements, view.totalPages], [1, 21, 2]);
  const empty = toNotificationsPageView({ content: undefined as never, page: undefined as never, size: 20, totalElements: undefined as never, totalPages: undefined as never }, NOW);
  assert.deepEqual(empty, { items: [], page: 0, totalElements: 0, totalPages: 0 });
});

test('insignia: vacía sin pendientes, el número hasta 9 y «9+» desde 10', () => {
  assert.equal(unreadBadge(null), '');
  assert.equal(unreadBadge(0), '');
  assert.equal(unreadBadge(1), '1');
  assert.equal(unreadBadge(9), '9');
  assert.equal(unreadBadge(10), '9+');
  assert.equal(unreadBadge(250), '9+');
});
