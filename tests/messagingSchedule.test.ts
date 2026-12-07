import test from 'node:test';
import assert from 'node:assert/strict';
import { OUTSIDE_HOURS_NOTICE, SENDING_NOTICE, isWithinSendingHours } from '../src/lib/messagingSchedule';

// FRONT #187: ventana de envío [08:00, 18:00) en America/Lima (UTC-5, sin horario de verano). Fechas fijas, sin reloj real.
const lima = (time: string) => new Date(`2026-11-02T${time}-05:00`);

test('07:59 bloquea, 08:00 permite', () => {
  assert.equal(isWithinSendingHours(lima('07:59:59')), false);
  assert.equal(isWithinSendingHours(lima('08:00:00')), true);
});

test('17:59 permite, 18:00 bloquea', () => {
  assert.equal(isWithinSendingHours(lima('17:59:59')), true);
  assert.equal(isWithinSendingHours(lima('18:00:00')), false);
});

test('medianoche y mediodía', () => {
  assert.equal(isWithinSendingHours(lima('00:00:00')), false);
  assert.equal(isWithinSendingHours(lima('12:30:00')), true);
  assert.equal(isWithinSendingHours(lima('23:59:59')), false);
});

test('se evalúa en la hora de Lima, no en la del servidor o el navegador', () => {
  // 13:00Z es 08:00 en Lima; 12:59Z es 07:59.
  assert.equal(isWithinSendingHours(new Date('2026-11-02T13:00:00Z')), true);
  assert.equal(isWithinSendingHours(new Date('2026-11-02T12:59:59Z')), false);
  // 23:00Z es 18:00 en Lima; 22:59Z es 17:59.
  assert.equal(isWithinSendingHours(new Date('2026-11-02T22:59:59Z')), true);
  assert.equal(isWithinSendingHours(new Date('2026-11-02T23:00:00Z')), false);
  // 08:00 UTC sería «en horario» en UTC, pero es 03:00 en Lima.
  assert.equal(isWithinSendingHours(new Date('2026-11-02T08:00:00Z')), false);
});

test('los textos del aviso mencionan el horario y la ausencia de adjuntos', () => {
  assert.equal(SENDING_NOTICE, 'Envío de mensajes de 8:00 a 18:00. No se permiten adjuntos.');
  assert.match(OUTSIDE_HOURS_NOTICE, /8:00 a 18:00/);
});
