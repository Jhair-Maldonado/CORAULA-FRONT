import test from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import httpClient from '../src/services/httpClient';
import { FORBIDDEN_ACTION_MESSAGE } from '../src/config/permissions';
import {
  BLOCKED_BY_FILTER_MESSAGE, MessagingValidationError, OUTSIDE_HOURS_MESSAGE, isBlockedByFilter, isOutsideHours, messagingErrorMessage, messagingService, parseMessage,
} from '../src/services/messagingService';
import { CONTENT_MAX, REASON_MAX, SUBJECT_MAX } from '../src/types/messagingApi';

// FRONT #187: servicio de mensajería. Datos ficticios; ninguna prueba sale a la red.
async function withAdapter(
  handler: (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>,
  run: (calls: InternalAxiosRequestConfig[]) => Promise<void>,
) {
  const original = httpClient.defaults.adapter;
  const calls: InternalAxiosRequestConfig[] = [];
  httpClient.defaults.adapter = async config => { calls.push(config); return handler(config); };
  try { await run(calls); } finally { httpClient.defaults.adapter = original; }
}
const reply = (config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse => ({ status, data, config, statusText: 'OK', headers: new AxiosHeaders() });
function httpError(status: number, code?: string, message = 'PRIVATE DETAIL'): AxiosError {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data: { error: 'X', message, ...(code ? { code } : {}) }, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}
const body = (config: InternalAxiosRequestConfig) => (typeof config.data === 'string' ? JSON.parse(config.data) : config.data);

const summary = (over: object = {}) => ({
  id: 5, subject: null, studentId: 57, studentName: 'Ana Arias Demo', sectionId: 10, createdAt: '2026-11-02T14:00:00Z', lastMessageAt: null,
  participants: [{ userId: 960, role: 'DOCENTE', fullName: 'Rosa Quispe Demo', joinedAt: '2026-11-02T14:00:00Z' }], ...over,
});
const msg = (over: object = {}) => ({
  id: 9, conversationId: 5, senderUserId: 960, senderName: 'Rosa Quispe Demo', senderRole: 'DOCENTE', content: 'Hola', sentAt: '2026-11-02T15:00:00Z', ...over,
});
const page = (content: unknown[], over: object = {}) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1, ...over });

test('list: ruta, parámetros por defecto y página verificada', async () => {
  await withAdapter(config => reply(config, page([summary()])), async calls => {
    const result = await messagingService.list();
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/me/conversations');
    assert.deepEqual(calls[0].params, { page: 0, size: 20 });
    assert.equal(result.content[0].id, 5);
  });
  await withAdapter(config => reply(config, page([summary()], { page: 2, size: 50 })), async calls => {
    await messagingService.list({ page: 2, size: 50 });
    assert.deepEqual(calls[0].params, { page: 2, size: 50 });
  });
});

test('list: la señal de cancelación llega a la petición', async () => {
  await withAdapter(config => reply(config, page([])), async calls => {
    const controller = new AbortController();
    await messagingService.list({}, controller.signal);
    assert.equal(calls[0].signal, controller.signal);
  });
});

test('validación local sin red: paginación, ids, contenido, asunto, motivo', async () => {
  await withAdapter(config => reply(config, page([])), async calls => {
    for (const query of [{ page: -1 }, { size: 0 }, { size: 101 }, { size: 1.5 }, { page: 2_000_000 }]) {
      await assert.rejects(messagingService.list(query), MessagingValidationError);
      await assert.rejects(messagingService.messages(1, query), MessagingValidationError);
    }
    for (const id of [0, -3, 1.5, Number.NaN]) {
      await assert.rejects(messagingService.detail(id), MessagingValidationError);
      await assert.rejects(messagingService.messages(id), MessagingValidationError);
      await assert.rejects(messagingService.send(id, 'Hola'), MessagingValidationError);
      await assert.rejects(messagingService.report(id, 1, 'Motivo'), MessagingValidationError);
      await assert.rejects(messagingService.guardianStudentTeachers(id), MessagingValidationError);
    }
    await assert.rejects(messagingService.report(1, 0, 'Motivo'), MessagingValidationError);
    for (const content of ['', '   ', 'x'.repeat(CONTENT_MAX + 1), undefined as unknown as string]) await assert.rejects(messagingService.send(1, content), MessagingValidationError);
    for (const reason of ['', '  ', 'x'.repeat(REASON_MAX + 1)]) await assert.rejects(messagingService.report(1, 2, reason), MessagingValidationError);
    await assert.rejects(messagingService.create({ studentId: 0 }), MessagingValidationError);
    await assert.rejects(messagingService.create({ studentId: 1, teacherId: 0 }), MessagingValidationError);
    await assert.rejects(messagingService.create({ studentId: 1, subject: 'x'.repeat(SUBJECT_MAX + 1) }), MessagingValidationError);
    await assert.rejects(messagingService.create({ studentId: 1, initialMessage: '   ' }), MessagingValidationError);
    await assert.rejects(messagingService.create({ studentId: 1, initialMessage: 'x'.repeat(CONTENT_MAX + 1) }), MessagingValidationError);
    assert.deepEqual(calls, []);
  });
});

test('límites exactos permitidos: 2000 caracteres, 150 de asunto y 500 de motivo', async () => {
  await withAdapter(config => (config.method === 'post' && String(config.url).endsWith('/reports')
    ? reply(config, { id: 1, messageId: 9, conversationId: 5 }, 201)
    : config.method === 'post' && String(config.url).endsWith('/messages') ? reply(config, msg(), 201) : reply(config, summary(), 201)), async calls => {
    await messagingService.send(5, 'x'.repeat(CONTENT_MAX));
    await messagingService.report(5, 9, 'x'.repeat(REASON_MAX));
    await messagingService.create({ studentId: 57, subject: 'x'.repeat(SUBJECT_MAX), initialMessage: 'x'.repeat(CONTENT_MAX) });
    assert.equal(calls.length, 3);
  });
});

test('detail y messages: rutas, parámetros y verificación de la conversación', async () => {
  await withAdapter(config => reply(config, String(config.url).endsWith('/messages') ? page([msg(), msg({ id: 8 })]) : summary()), async calls => {
    assert.equal((await messagingService.detail(5)).studentName, 'Ana Arias Demo');
    assert.equal(calls[0].url, '/v1/me/conversations/5');
    const result = await messagingService.messages(5, { page: 0, size: 30 }).catch(() => null);
    assert.equal(result, null, 'page.size distinto del pedido se rechaza');
    const ok = await messagingService.messages(5);
    assert.equal(calls[2].url, '/v1/me/conversations/5/messages');
    assert.deepEqual(calls[2].params, { page: 0, size: 20 });
    assert.deepEqual(ok.content.map(m => m.id), [9, 8]);
  });
  await withAdapter(config => reply(config, summary({ id: 6 })), async () => {
    await assert.rejects(messagingService.detail(5), /no pudo verificarse/);
  });
  await withAdapter(config => reply(config, page([msg({ conversationId: 6 })])), async () => {
    await assert.rejects(messagingService.messages(5), /no pudo verificarse/);
  });
});

test('respuestas con forma distinta del contrato se rechazan', async () => {
  for (const data of [null, [], { content: 'x' }, page([summary()], { totalPages: -1 }), page([msg({ reportedByMe: 'no' })]), page([msg({ reportedByMe: 1 })])]) {
    await withAdapter(config => reply(config, data), async () => {
      await assert.rejects(messagingService.list(), /no pudo verificarse/);
      await assert.rejects(messagingService.messages(5), /no pudo verificarse/);
    });
  }
  await withAdapter(config => reply(config, { id: 5 }, 201), async () => {
    await assert.rejects(messagingService.create({ studentId: 57 }), /no pudo verificarse/);
    await assert.rejects(messagingService.send(5, 'Hola'), /no pudo verificarse/);
  });
});

test('un senderRole desconocido no invalida la página: el mensaje queda con rol nulo', async () => {
  await withAdapter(config => reply(config, page([msg({ id: 1, senderRole: 'ADMINISTRADOR' }), msg({ id: 2 })])), async () => {
    const result = await messagingService.messages(5);
    assert.deepEqual(result.content.map(m => m.senderRole), [null, 'DOCENTE']);
  });
  await withAdapter(config => reply(config, page([msg({ senderRole: 7 })])), async () => {
    await assert.rejects(messagingService.messages(5), /no pudo verificarse/);
  });
});

test('create: el apoderado envía teacherId; el docente lo omite; textos recortados y vacíos omitidos', async () => {
  await withAdapter(config => reply(config, summary(), 201), async calls => {
    await messagingService.create({ studentId: 57, teacherId: 201, subject: '  Fracciones  ', includeStudent: false, initialMessage: '  Buenos días  ' });
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/v1/me/conversations');
    assert.deepEqual(body(calls[0]), { studentId: 57, teacherId: 201, subject: 'Fracciones', includeStudent: false, initialMessage: 'Buenos días' });
    await messagingService.create({ studentId: 57, subject: '   ', initialMessage: 'Hola' });
    assert.deepEqual(body(calls[1]), { studentId: 57, initialMessage: 'Hola' });
    assert.equal('teacherId' in body(calls[1]), false);
  });
});

test('send y report: ruta y cuerpo', async () => {
  await withAdapter(config => (String(config.url).endsWith('/reports') ? reply(config, { id: 3, messageId: 9, conversationId: 5 }, 201) : reply(config, msg(), 201)), async calls => {
    const sent = await messagingService.send(5, '  Hola  ');
    assert.equal(calls[0].url, '/v1/me/conversations/5/messages');
    assert.deepEqual(body(calls[0]), { content: 'Hola' });
    assert.equal(sent.id, 9);
    await messagingService.report(5, 9, '  Lenguaje inapropiado  ');
    assert.equal(calls[1].method, 'post');
    assert.equal(calls[1].url, '/v1/me/conversations/5/messages/9/reports');
    assert.deepEqual(body(calls[1]), { reason: 'Lenguaje inapropiado' });
  });
});

test('docentes del apoderado: ruta, lista vacía y forma verificada', async () => {
  await withAdapter(config => reply(config, [{ teacherId: 201, fullName: 'Rosa Quispe Demo', courses: ['Matemática'] }]), async calls => {
    const teachers = await messagingService.guardianStudentTeachers(57);
    assert.equal(calls[0].url, '/v1/guardian/students/57/teachers');
    assert.deepEqual(teachers, [{ teacherId: 201, fullName: 'Rosa Quispe Demo', courses: ['Matemática'] }]);
  });
  await withAdapter(config => reply(config, []), async () => { assert.deepEqual(await messagingService.guardianStudentTeachers(58), []); });
  for (const data of [{}, [{ teacherId: 0, fullName: 'X', courses: [] }], [{ teacherId: 1, fullName: 'X', courses: [1] }]]) {
    await withAdapter(config => reply(config, data), async () => { await assert.rejects(messagingService.guardianStudentTeachers(57), /no pudo verificarse/); });
  }
});

const CODES: Array<[number, string, string]> = [
  [409, 'MESSAGING_OUTSIDE_HOURS', 'Solo puedes enviar mensajes de 8:00 a 18:00. Puedes leer la conversación en cualquier momento.'],
  [422, 'MESSAGE_BLOCKED_BY_FILTER', 'Tu mensaje no se envió porque contiene palabras no permitidas. Revísalo y vuelve a intentarlo.'],
  [403, 'CONVERSATION_ACCESS_DENIED', FORBIDDEN_ACTION_MESSAGE],
  [404, 'CONVERSATION_NOT_FOUND', 'La conversación ya no está disponible.'],
  [404, 'MESSAGE_NOT_FOUND', 'El mensaje ya no está disponible.'],
  [403, 'TEACHER_NOT_ASSIGNED_TO_SECTION', 'Solo puedes escribir sobre alumnos de tus secciones.'],
  [403, 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT', 'Solo el apoderado principal puede iniciar conversaciones.'],
  [409, 'PRIMARY_GUARDIAN_UNAVAILABLE', 'El alumno no tiene un apoderado principal con cuenta activa.'],
  [409, 'STUDENT_ACCOUNT_UNAVAILABLE', 'El alumno no tiene una cuenta activa; desmarca "Incluir al alumno".'],
  [409, 'TEACHER_ACCOUNT_UNAVAILABLE', 'El docente no está disponible.'],
  [404, 'TEACHER_NOT_AVAILABLE', 'El docente no está disponible.'],
  [404, 'STUDENT_ENROLLMENT_NOT_AVAILABLE', 'El alumno no tiene una matrícula activa.'],
  [403, 'TEACHER_CONTEXT_NOT_AVAILABLE', FORBIDDEN_ACTION_MESSAGE],
  [403, 'GUARDIAN_CONTEXT_NOT_AVAILABLE', FORBIDDEN_ACTION_MESSAGE],
  [403, 'USER_CONTEXT_NOT_AVAILABLE', FORBIDDEN_ACTION_MESSAGE],
  [403, 'CONVERSATION_CREATION_FORBIDDEN', FORBIDDEN_ACTION_MESSAGE],
  [400, 'MESSAGING_VALIDATION_ERROR', 'Revisa el mensaje e intenta nuevamente.'],
];

test('mensaje en español para cada código del contrato, sin el message del backend', () => {
  assert.equal(OUTSIDE_HOURS_MESSAGE, CODES[0][2]);
  assert.equal(BLOCKED_BY_FILTER_MESSAGE, CODES[1][2]);
  for (const [status, code, expected] of CODES) {
    for (const action of ['list', 'detail', 'messages', 'create', 'send', 'report', 'teachers'] as const) {
      assert.equal(messagingErrorMessage(httpError(status, code), action), expected, `${code} (${action})`);
    }
  }
});

test('403 sin code, 401, 400 sin code, red, 500 y códigos con estado ajeno', () => {
  assert.equal(messagingErrorMessage(httpError(403), 'send'), FORBIDDEN_ACTION_MESSAGE);
  assert.equal(messagingErrorMessage(httpError(401), 'list'), 'Tu sesión expiró. Vuelve a iniciar sesión.');
  assert.equal(messagingErrorMessage(httpError(400), 'send'), 'Revisa el mensaje e intenta nuevamente.');
  const network = new AxiosError('Network Error', 'ERR_NETWORK');
  assert.equal(messagingErrorMessage(network, 'send'), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500, 'MESSAGING_INTERNAL_ERROR'), 'send'), 'No se pudo enviar el mensaje. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500), 'list'), 'No se pudieron cargar las conversaciones. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500), 'messages'), 'No se pudieron cargar los mensajes. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500), 'create'), 'No se pudo crear la conversación. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500), 'report'), 'No se pudo enviar el reporte. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(httpError(500), 'teachers'), 'No se pudieron cargar los docentes. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(new Error('boom'), 'send'), 'No se pudo enviar el mensaje. Intenta nuevamente.');
  // Un code que llega con un estado que no le corresponde se ignora y manda el estado HTTP.
  assert.equal(messagingErrorMessage(httpError(500, 'MESSAGE_BLOCKED_BY_FILTER'), 'send'), 'No se pudo enviar el mensaje. Intenta nuevamente.');
  assert.equal(messagingErrorMessage(new MessagingValidationError('Escribe un mensaje.'), 'send'), 'Escribe un mensaje.');
  for (const [status, code] of CODES) assert.ok(!messagingErrorMessage(httpError(status, code, 'PRIVATE'), 'send').includes('PRIVATE'));
  assert.equal(isOutsideHours(httpError(409, 'MESSAGING_OUTSIDE_HOURS')), true);
  assert.equal(isOutsideHours(httpError(500, 'MESSAGING_OUTSIDE_HOURS')), false);
  assert.equal(isBlockedByFilter(httpError(422, 'MESSAGE_BLOCKED_BY_FILTER')), true);
  assert.equal(isBlockedByFilter(httpError(409, 'MESSAGING_OUTSIDE_HOURS')), false);
});

test('parseMessage: sin reportedOpen ni reportedByMe es false; reportedOpen se ignora; reportedByMe booleano se respeta; otro valor se rechaza', async () => {
  const parsed = (over: object) => parseMessage(msg(over));
  assert.equal(parsed({}).reportedByMe, false);
  assert.equal(parsed({ reportedByMe: null }).reportedByMe, false);
  assert.equal(parsed({ reportedByMe: true }).reportedByMe, true);
  assert.equal(parsed({ reportedByMe: false }).reportedByMe, false);
  // SECURITY: reportedOpen (true cuando cualquiera reportó) no se lee, ni siquiera con un valor raro.
  assert.equal(parsed({ reportedOpen: true }).reportedByMe, false);
  assert.equal(parsed({ reportedOpen: 'no' }).reportedByMe, false);
  assert.ok(!('reportedOpen' in parsed({ reportedOpen: true })));
  assert.throws(() => parsed({ reportedByMe: 'si' }), /no pudo verificarse/);
  assert.throws(() => parsed({ reportedByMe: 0 }), /no pudo verificarse/);
});
