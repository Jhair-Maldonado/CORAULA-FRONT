import test from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import httpClient from '../src/services/httpClient';
import { FORBIDDEN_ACTION_MESSAGE } from '../src/config/permissions';
import {
  MANAGEMENT_MESSAGING_STATUSES, ManagementMessagingValidationError, managementMessagingErrorCode, managementMessagingErrorMessage, managementMessagingService,
  type ManagementMessagingAction,
} from '../src/services/management/managementMessagingService';
import { REASON_MAX, TERM_MAX } from '../src/types/messagingApi';

// FRONT #188: servicio de moderación de mensajería. Datos ficticios; ninguna prueba sale a la red.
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
const httpError = (config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError =>
  new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
const body = (config: InternalAxiosRequestConfig) => JSON.parse(String(config.data));

const page = (content: unknown[], over: object = {}) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1, ...over });
const report = (over: object = {}) => ({
  id: 7, messageId: 11, conversationId: 3, reportedByUserId: 961, reason: 'Motivo ficticio', status: 'OPEN', createdAt: '2026-11-02T15:00:00Z',
  resolvedByUserId: null, resolutionReason: null, resolvedAt: null, ...over,
});
const resolvedReport = (over: object = {}) => report({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Aclarado', resolvedAt: '2026-11-03T15:00:00Z', ...over });
const alert = (over: object = {}) => ({
  id: 5, type: 'MESSAGE_REPORTED', conversationId: 3, messageId: 11, reportId: 7, userId: 961, detail: 'Motivo ficticio', status: 'OPEN', createdAt: '2026-11-02T15:00:00Z',
  resolvedByUserId: null, resolutionReason: null, resolvedAt: null, ...over,
});
const blocked = (over: object = {}) => alert({ type: 'BLOCKED_TERM', messageId: null, reportId: null, detail: 'Intento de envío bloqueado por término filtrado: x', ...over });
const term = (over: object = {}) => ({ id: 1, term: 'Palabra', normalizedTerm: 'palabra', active: true, createdByUserId: 900, createdAt: '2026-11-01T10:00:00Z', ...over });
const conversation = (over: object = {}) => ({
  id: 3, subject: null, studentId: 57, studentName: 'Ana Arias Demo', sectionId: 10, createdAt: '2026-11-02T14:00:00Z', lastMessageAt: null,
  participants: [{ userId: 960, role: 'DOCENTE', fullName: 'Rosa Quispe Demo', joinedAt: '2026-11-02T14:00:00Z' }], ...over,
});
const message = (over: object = {}) => ({ id: 11, conversationId: 3, senderUserId: 960, senderName: 'Rosa Quispe Demo', senderRole: 'DOCENTE', content: 'Hola', sentAt: '2026-11-02T15:00:00Z', ...over });

test('listReports y listAlerts envían solo la lista blanca de parámetros', async () => {
  await withAdapter(config => reply(config, page([], { page: config.params.page })), async calls => {
    await managementMessagingService.listReports({ status: 'OPEN', page: 2, size: 20, evil: 'x' } as never);
    await managementMessagingService.listAlerts({ status: 'RESOLVED', type: 'BLOCKED_TERM', page: 0, size: 20, extra: 1 } as never);
    await managementMessagingService.listReports();
    assert.equal(calls[0].url, '/v1/management/messaging/reports');
    assert.deepEqual(calls[0].params, { page: 2, size: 20, status: 'OPEN' });
    assert.equal(calls[1].url, '/v1/management/messaging/alerts');
    assert.deepEqual(calls[1].params, { page: 0, size: 20, status: 'RESOLVED', type: 'BLOCKED_TERM' });
    assert.deepEqual(calls[2].params, { page: 0, size: 20 });
  });
});

test('validación sin red: status, type, paginación, ids, motivo y término inválidos', async () => {
  await withAdapter(config => reply(config, page([])), async calls => {
    for (const query of [{ status: 'DONE' }, { status: 'open' }, { page: -1 }, { size: 0 }, { size: 101 }, { page: 1.5 }]) {
      await assert.rejects(managementMessagingService.listReports(query as never), ManagementMessagingValidationError);
    }
    await assert.rejects(managementMessagingService.listAlerts({ type: 'OTHER' } as never), ManagementMessagingValidationError);
    for (const reason of ['', '   ', 'x'.repeat(REASON_MAX + 1)]) {
      await assert.rejects(managementMessagingService.resolveReport(7, reason), ManagementMessagingValidationError);
      await assert.rejects(managementMessagingService.resolveAlert(5, reason), ManagementMessagingValidationError);
      await assert.rejects(managementMessagingService.supervise(3, reason), ManagementMessagingValidationError);
    }
    for (const id of [0, -1, 1.5, Number.NaN]) {
      await assert.rejects(managementMessagingService.resolveReport(id, 'ok'), ManagementMessagingValidationError);
      await assert.rejects(managementMessagingService.resolveAlert(id, 'ok'), ManagementMessagingValidationError);
      await assert.rejects(managementMessagingService.supervise(id, 'ok'), ManagementMessagingValidationError);
      await assert.rejects(managementMessagingService.deleteTerm(id), ManagementMessagingValidationError);
    }
    await assert.rejects(managementMessagingService.supervise(3, 'ok', { size: 101 }), ManagementMessagingValidationError);
    for (const text of ['', '   ', 'x'.repeat(TERM_MAX + 1), '¡¡¡', ' ... - ']) await assert.rejects(managementMessagingService.addTerm(text), ManagementMessagingValidationError);
    await assert.rejects(managementMessagingService.addTerm('---'), /al menos una letra o número/);
    assert.deepEqual(calls, []);
  });
});

test('términos: lista, alta con recorte, borrado 204 y respuestas inválidas', async () => {
  await withAdapter(config => reply(config, [term(), term({ id: 2, term: 'Otra', normalizedTerm: 'otra' })]), async calls => {
    assert.deepEqual((await managementMessagingService.listTerms()).map(t => t.id), [1, 2]);
    assert.equal(calls[0].url, '/v1/management/messaging/terms');
  });
  await withAdapter(config => reply(config, term({ term: 'Nueva' }), 201), async calls => {
    assert.equal((await managementMessagingService.addTerm('  Nueva  ')).term, 'Nueva');
    assert.equal(calls[0].method, 'post');
    assert.deepEqual(body(calls[0]), { term: 'Nueva' });
  });
  await withAdapter(config => reply(config, undefined, 204), async calls => {
    assert.equal(await managementMessagingService.deleteTerm(4), undefined);
    assert.equal(calls[0].method, 'delete');
    assert.equal(calls[0].url, '/v1/management/messaging/terms/4');
  });
  for (const data of [null, {}, [term({ id: 'x' })], [term(), term()], [term({ active: 'si' })]]) {
    await withAdapter(config => reply(config, data), async () => { await assert.rejects(managementMessagingService.listTerms(), /no pudo verificarse/); });
  }
  await withAdapter(config => reply(config, { id: 1 }, 201), async () => { await assert.rejects(managementMessagingService.addTerm('x'), /no pudo verificarse/); });
});

test('listReports: respuesta válida y rechazo de páginas incoherentes con el contrato', async () => {
  await withAdapter(config => reply(config, page([report(), resolvedReport({ id: 8 })])), async () => {
    const result = await managementMessagingService.listReports();
    assert.deepEqual(result.content.map(r => r.status), ['OPEN', 'RESOLVED']);
  });
  const bad: Array<[string, unknown]> = [
    ['filtro aplicado', page([resolvedReport()])],
    ['página distinta', page([], { page: 3 })],
    ['tamaño distinto', page([], { size: 50 })],
    ['más elementos que el tamaño', page(Array.from({ length: 21 }, (_, i) => report({ id: i + 1 })))],
    ['ids repetidos', page([report(), report()])],
    ['estado desconocido', page([report({ status: 'PENDING' })])],
    ['abierto con datos de resolución', page([report({ resolvedByUserId: 900 })])],
    ['resuelto sin datos de resolución', page([report({ status: 'RESOLVED' })])],
    ['sin cuerpo', null],
  ];
  for (const [name, data] of bad) {
    await withAdapter(config => reply(config, data), async () => {
      await assert.rejects(managementMessagingService.listReports({ status: name === 'filtro aplicado' ? 'OPEN' : undefined }), /no pudo verificarse/, name);
    });
  }
});

test('listAlerts: tipo y estado aplicados, coherencia por tipo y ids únicos', async () => {
  await withAdapter(config => reply(config, page([alert(), blocked({ id: 6, conversationId: null })])), async () => {
    const result = await managementMessagingService.listAlerts();
    assert.equal(result.content[1].conversationId, null);
  });
  const bad: Array<[object, unknown]> = [
    [{ type: 'BLOCKED_TERM' }, page([alert()])],
    [{ status: 'RESOLVED' }, page([alert()])],
    [{}, page([alert({ type: 'OTHER' })])],
    [{}, page([blocked({ reportId: 7 })])],
    [{}, page([alert(), alert()])],
    [{}, page([alert({ userId: 'x' })])],
  ];
  for (const [query, data] of bad) {
    await withAdapter(config => reply(config, data), async () => { await assert.rejects(managementMessagingService.listAlerts(query), /no pudo verificarse/); });
  }
});

test('listAlerts acepta una alerta MESSAGE_REPORTED huérfana (FK ON DELETE SET NULL tras la retención)', async () => {
  const orphan = alert({ id: 8, conversationId: null, messageId: null, reportId: null, status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Aclarado', resolvedAt: '2026-11-03T15:00:00Z' });
  await withAdapter(config => reply(config, page([alert(), orphan, alert({ id: 9, reportId: null, messageId: null })])), async () => {
    const result = await managementMessagingService.listAlerts();
    assert.deepEqual(result.content.map(item => [item.id, item.reportId, item.messageId, item.conversationId]), [[5, 7, 11, 3], [8, null, null, null], [9, null, null, 3]]);
  });
});

test('resolveReport y resolveAlert envían el motivo recortado y verifican el recurso devuelto', async () => {
  await withAdapter(config => reply(config, resolvedReport()), async calls => {
    const result = await managementMessagingService.resolveReport(7, '  Aclarado  ');
    assert.equal(result.status, 'RESOLVED');
    assert.equal(calls[0].url, '/v1/management/messaging/reports/7/resolve');
    assert.deepEqual(body(calls[0]), { reason: 'Aclarado' });
  });
  await withAdapter(config => reply(config, resolvedReport({ id: 9 })), async () => { await assert.rejects(managementMessagingService.resolveReport(7, 'ok'), /no pudo verificarse/); });
  await withAdapter(config => reply(config, report()), async () => { await assert.rejects(managementMessagingService.resolveReport(7, 'ok'), /no pudo verificarse/); });
  await withAdapter(config => reply(config, blocked({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Revisado', resolvedAt: '2026-11-03T15:00:00Z' })), async calls => {
    assert.equal((await managementMessagingService.resolveAlert(5, 'Revisado')).status, 'RESOLVED');
    assert.equal(calls[0].url, '/v1/management/messaging/alerts/5/resolve');
  });
  await withAdapter(config => reply(config, blocked({ id: 6, status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'R', resolvedAt: '2026-11-03T15:00:00Z' })), async () => {
    await assert.rejects(managementMessagingService.resolveAlert(5, 'R'), /no pudo verificarse/);
  });
});

test('supervise: POST con motivo y paginación, conversación y mensajes coherentes', async () => {
  const ok = (config: InternalAxiosRequestConfig) => reply(config, { conversation: conversation(), messages: page([message()], { size: 50 }) });
  await withAdapter(ok, async calls => {
    const result = await managementMessagingService.supervise(3, '  Revisión  ');
    assert.equal(result.messages.content[0].reportedByMe, false);
    assert.deepEqual(body(calls[0]), { reason: 'Revisión' });
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/v1/management/messaging/conversations/3/supervise');
    assert.deepEqual(calls[0].params, { page: 0, size: 50 });
  });
  // La página pedida tiene que ser la devuelta (con page=1 el backend responde page 1).
  await withAdapter(config => reply(config, { conversation: conversation(), messages: page([], { page: 1, size: 50, totalPages: 2 }) }), async () => {
    assert.equal((await managementMessagingService.supervise(3, 'x', { page: 1 })).messages.page, 1);
  });
  const bad: unknown[] = [
    null,
    { conversation: conversation({ id: 4 }), messages: page([], { size: 50 }) },
    { conversation: conversation(), messages: page([message({ conversationId: 9 })], { size: 50 }) },
    { conversation: conversation(), messages: page([message(), message()], { size: 50 }) },
    { conversation: conversation(), messages: page([], { size: 20 }) },
    { conversation: { id: 3 }, messages: page([], { size: 50 }) },
  ];
  for (const data of bad) await withAdapter(config => reply(config, data), async () => { await assert.rejects(managementMessagingService.supervise(3, 'x'), /no pudo verificarse/); });
});

test('todas las llamadas llevan el AbortSignal recibido', async () => {
  const signal = new AbortController().signal;
  await withAdapter(config => reply(config, config.url?.endsWith('/terms') && config.method === 'get' ? [] : page([])), async calls => {
    await managementMessagingService.listTerms(signal);
    await managementMessagingService.listReports({}, signal);
    await managementMessagingService.listAlerts({}, signal);
    assert.ok(calls.every(call => call.signal === signal));
  });
});

const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
const ACTIONS: ManagementMessagingAction[] = ['listReports', 'listAlerts', 'listTerms', 'addTerm', 'deleteTerm', 'resolveReport', 'resolveAlert', 'supervise'];

test('mensajes por code respetando su HTTP; nunca el message del backend; 409 sin code es genérico', () => {
  const msg = (status: number, code: string | undefined, action: ManagementMessagingAction) =>
    managementMessagingErrorMessage(httpError(config, status, { error: 'X', message: 'PRIVATE DETAIL', ...(code ? { code } : {}) }), action);
  assert.equal(msg(409, 'DUPLICATE_FORBIDDEN_TERM', 'addTerm'), 'Ese término ya está en la lista.');
  assert.equal(msg(409, 'REPORT_ALREADY_RESOLVED', 'resolveReport'), 'El reporte ya fue resuelto. La lista se está actualizando.');
  assert.equal(msg(409, 'ALERT_ALREADY_RESOLVED', 'resolveAlert'), 'La alerta ya fue resuelta. La lista se está actualizando.');
  assert.equal(msg(409, 'ALERT_REPORT_NOT_AVAILABLE', 'resolveAlert'), 'El mensaje reportado ya no está disponible, por lo que esta alerta no se puede resolver. La lista se está actualizando.');
  assert.equal(msg(404, 'ALERT_REPORT_NOT_AVAILABLE', 'resolveAlert'), 'No se pudo resolver la alerta. Intenta nuevamente.', 'solo con su estado 409');
  assert.equal(msg(404, 'REPORT_NOT_FOUND', 'resolveReport'), 'El reporte ya no está disponible.');
  assert.equal(msg(404, 'ALERT_NOT_FOUND', 'resolveAlert'), 'La alerta ya no está disponible.');
  assert.equal(msg(404, 'CONVERSATION_NOT_FOUND', 'supervise'), 'La conversación ya no está disponible.');
  assert.equal(msg(404, 'FORBIDDEN_TERM_NOT_FOUND', 'deleteTerm'), 'El término ya no existe.');
  assert.equal(msg(400, 'MESSAGING_VALIDATION_ERROR', 'addTerm'), 'Revisa los datos e intenta nuevamente.');
  assert.equal(msg(403, 'USER_CONTEXT_NOT_AVAILABLE', 'listReports'), FORBIDDEN_ACTION_MESSAGE);
  assert.equal(msg(403, undefined, 'listReports'), FORBIDDEN_ACTION_MESSAGE);
  assert.equal(msg(401, undefined, 'listReports'), 'Tu sesión expiró. Vuelve a iniciar sesión.');
  // Un code con un estado que no es el suyo se ignora y manda el estado HTTP.
  assert.equal(msg(500, 'DUPLICATE_FORBIDDEN_TERM', 'addTerm'), 'No se pudo agregar el término. Intenta nuevamente.');
  // 409 sin code o con un code desconocido: texto genérico de la acción.
  assert.equal(msg(409, undefined, 'resolveReport'), 'No se pudo resolver el reporte. Intenta nuevamente.');
  assert.equal(msg(409, 'OTRO_CODE', 'addTerm'), 'No se pudo agregar el término. Intenta nuevamente.');
  assert.equal(msg(500, 'MESSAGING_INTERNAL_ERROR', 'supervise'), 'No se pudo abrir la conversación. Intenta nuevamente.');
  for (const action of ACTIONS) for (const status of [400, 403, 404, 409, 500]) assert.ok(!msg(status, undefined, action).includes('PRIVATE'), `${action} ${status}`);
  assert.equal(managementMessagingErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK', config), 'listReports'), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  assert.equal(managementMessagingErrorMessage(new Error('contrato'), 'listAlerts'), 'No se pudieron cargar las alertas. Intenta nuevamente.');
  assert.equal(managementMessagingErrorMessage(new ManagementMessagingValidationError('Local.'), 'addTerm'), 'Local.');
});

test('managementMessagingErrorCode solo acepta un code con su estado HTTP', () => {
  assert.equal(managementMessagingErrorCode(httpError(config, 409, { code: 'DUPLICATE_FORBIDDEN_TERM' })), 'DUPLICATE_FORBIDDEN_TERM');
  assert.equal(managementMessagingErrorCode(httpError(config, 404, { code: 'DUPLICATE_FORBIDDEN_TERM' })), null);
  assert.equal(managementMessagingErrorCode(httpError(config, 409, { code: 'NOPE' })), null);
  assert.equal(managementMessagingErrorCode(new Error('x')), null);
  assert.deepEqual(Object.keys(MANAGEMENT_MESSAGING_STATUSES).sort(), [
    'ALERT_ALREADY_RESOLVED', 'ALERT_NOT_FOUND', 'ALERT_REPORT_NOT_AVAILABLE', 'CONVERSATION_NOT_FOUND', 'DUPLICATE_FORBIDDEN_TERM', 'FORBIDDEN_TERM_NOT_FOUND', 'MESSAGING_INTERNAL_ERROR',
    'MESSAGING_VALIDATION_ERROR', 'REPORT_ALREADY_RESOLVED', 'REPORT_NOT_FOUND', 'USER_CONTEXT_NOT_AVAILABLE',
  ]);
});

// BACK #199: nombres legibles, aditivos y de parseo tolerante.
test('listReports y listAlerts leen los cuatro campos nuevos de nombre y rol (#199)', async () => {
  const named = { reporterName: 'María Paz', reporterRole: 'APODERADO', resolvedByName: 'Dirección Escolar', studentName: 'Luis Paz' };
  await withAdapter(config => reply(config, page([report(named)])), async () => {
    const [item] = (await managementMessagingService.listReports()).content;
    assert.deepEqual([item.reporterName, item.reporterRole, item.resolvedByName, item.studentName], ['María Paz', 'APODERADO', 'Dirección Escolar', 'Luis Paz']);
  });
  const alertNamed = { userName: 'María Paz', userRole: 'DIRECTIVO', resolvedByName: 'Dirección Escolar', studentName: 'Luis Paz' };
  await withAdapter(config => reply(config, page([alert(alertNamed)])), async () => {
    const [item] = (await managementMessagingService.listAlerts()).content;
    assert.deepEqual([item.userName, item.userRole, item.resolvedByName, item.studentName], ['María Paz', 'DIRECTIVO', 'Dirección Escolar', 'Luis Paz']);
  });
});

test('parseo tolerante de los campos nuevos: ausentes, null, de tipo erróneo o con rol desconocido pasan a null sin invalidar la respuesta (#199)', async () => {
  await withAdapter(config => reply(config, page([report(), report({ id: 8, reporterName: null, reporterRole: null, resolvedByName: null, studentName: null }),
    report({ id: 9, reporterName: 42, reporterRole: 'SUPERUSUARIO', resolvedByName: { x: 1 }, studentName: true })])), async () => {
    for (const item of (await managementMessagingService.listReports()).content) {
      assert.deepEqual([item.reporterName, item.reporterRole, item.resolvedByName, item.studentName], [null, null, null, null]);
    }
  });
  await withAdapter(config => reply(config, page([alert(), alert({ id: 6, userName: null, userRole: null }), alert({ id: 7, userName: 5, userRole: 'ROOT', resolvedByName: [], studentName: 0 })])), async () => {
    for (const item of (await managementMessagingService.listAlerts()).content) {
      assert.deepEqual([item.userName, item.userRole, item.resolvedByName, item.studentName], [null, null, null, null]);
    }
  });
});

test('resolveAlert y resolveReport devuelven los nombres si vienen y toleran su ausencia (#199)', async () => {
  const done = alert({ status: 'RESOLVED', resolvedByUserId: 900, resolutionReason: 'Aclarado', resolvedAt: '2026-11-03T15:00:00Z', resolvedByName: 'Dirección Escolar' });
  await withAdapter(config => reply(config, done), async calls => {
    const result = await managementMessagingService.resolveAlert(5, 'Aclarado');
    assert.equal(result.resolvedByName, 'Dirección Escolar');
    assert.equal(calls[0].url, '/v1/management/messaging/alerts/5/resolve');
  });
  await withAdapter(config => reply(config, resolvedReport()), async () => {
    assert.equal((await managementMessagingService.resolveReport(7, 'Aclarado')).resolvedByName, null);
  });
});

test('resolveAlert con 409 ALERT_REPORT_NOT_AVAILABLE da el mensaje en español y conserva el code (#199)', async () => {
  await withAdapter(config => Promise.reject(httpError(config, 409, { error: 'Conflict', message: 'PRIVATE DETAIL', code: 'ALERT_REPORT_NOT_AVAILABLE' })), async () => {
    await assert.rejects(managementMessagingService.resolveAlert(5, 'Motivo'), (error: unknown) => {
      assert.equal(managementMessagingErrorCode(error), 'ALERT_REPORT_NOT_AVAILABLE');
      const message = managementMessagingErrorMessage(error, 'resolveAlert');
      assert.equal(message, 'El mensaje reportado ya no está disponible, por lo que esta alerta no se puede resolver. La lista se está actualizando.');
      assert.ok(!message.includes('PRIVATE'));
      return true;
    });
  });
});
