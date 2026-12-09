import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaAuditoria from '../feature/admin/vistas/(sistema)/auditoria/vistaAuditoria';
import { AlertasSeguridad } from '../feature/admin/vistas/(sistema)/auditoria/AlertasSeguridad';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore, type MockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import {
  EMPTY_ALERT_FILTERS, evidenceLabel, filterError, toListParams, toSecurityAlertView, toSecurityAlertsPageView, UNKNOWN_TYPE_LABEL,
} from '../src/adapters/securityAlertsAdapter';
import { securityAlertErrorMessage, securityAlertsService, SecurityAlertValidationError } from '../src/services/management/securityAlertsService';
import { useSecurityAlerts, type UseSecurityAlerts } from '../src/hooks/useSecurityAlerts';
import type { SecurityAlertResponse } from '../src/types/securityAlertsApi';

// FRONT #186 (RFC-027): alertas de seguridad en Auditoría. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const alert = (overrides: Partial<SecurityAlertResponse> = {}): SecurityAlertResponse => ({
  id: 7, type: 'MASS_GRADES', userId: 2, evidence: { count: 21, threshold: 20, windowMinutes: 10 }, createdAt: '2026-10-20T15:05:00Z',
  state: 'OPEN', reviewedBy: null, reviewReason: null, reviewedAt: null, ...overrides,
});

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

// ---------- Adapter ----------

test('adapter: alerta completa de cambios masivos con fecha es-PE, evidencia legible y sin enums', () => {
  const view = toSecurityAlertView(alert());
  assert.equal(view.typeLabel, 'Cambios masivos de notas');
  assert.equal(view.evidenceLabel, '21 cambios en 10 min (umbral 20)');
  assert.equal(view.stateLabel, 'Abierta');
  assert.equal(view.userLabel, 'Usuario #2');
  assert.equal(view.isOpen, true);
  assert.equal(view.reviewedByLabel, null);
  assert.ok(!/T\d\d:\d\d|Z$/.test(view.createdAtLabel), view.createdAtLabel);
  for (const value of [view.typeLabel, view.evidenceLabel, view.stateLabel, view.userLabel]) assert.ok(!/[A-Z]+_[A-Z_]+|\{|\}/.test(value), value);
});

test('adapter: MASS_ATTENDANCE y MASS_ACCOUNTS, y evidencia de regla traducida', () => {
  assert.equal(toSecurityAlertView(alert({ type: 'MASS_ATTENDANCE' })).typeLabel, 'Cambios masivos de asistencia');
  assert.equal(toSecurityAlertView(alert({ type: 'MASS_ACCOUNTS' })).typeLabel, 'Cambios masivos de cuentas');
  assert.equal(evidenceLabel({ count: 1, threshold: 20, windowMinutes: 10 }), '1 cambio en 10 min (umbral 20)');
  assert.equal(evidenceLabel({ rule: 'NEW_DEVICE' }), 'Se inició sesión desde un dispositivo nuevo.');
  assert.equal(evidenceLabel({ rule: 'REGLA_FUTURA' }), '—');
});

test('adapter: tipo desconocido, estado desconocido y datos nulos', () => {
  const unknown = toSecurityAlertView(alert({ type: 'TIPO_NUEVO', state: 'ESTADO_NUEVO' }));
  assert.equal(unknown.typeLabel, UNKNOWN_TYPE_LABEL);
  assert.equal(unknown.stateLabel, '—');
  const empty = toSecurityAlertView(alert({ userId: null, evidence: null, createdAt: '' }));
  assert.equal(empty.userLabel, 'Sistema');
  assert.equal(empty.evidenceLabel, '—');
  assert.equal(empty.createdAtLabel, '—');
  assert.equal(empty.createdAtIso, '');
  const page = toSecurityAlertsPageView({ content: undefined as never, page: undefined as never, size: undefined as never, totalElements: undefined as never, totalPages: undefined as never });
  assert.deepEqual(page, { items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
});

test('adapter: alerta revisada muestra quién, cuándo y el motivo; con nulos no inventa nada', () => {
  const reviewed = toSecurityAlertView(alert({ state: 'REVIEWED', reviewedBy: 1, reviewReason: 'Caso aclarado.', reviewedAt: '2026-10-21T14:00:00Z' }));
  assert.equal(reviewed.stateLabel, 'Revisada');
  assert.equal(reviewed.reviewedByLabel, 'Revisada por Usuario #1');
  assert.equal(reviewed.reviewReason, 'Caso aclarado.');
  assert.notEqual(reviewed.reviewedAtLabel, null);
  assert.equal(toSecurityAlertView(alert({ state: 'DISMISSED' })).stateLabel, 'Descartada');
  const bare = toSecurityAlertView(alert({ state: 'DISMISSED', reviewedBy: null, reviewReason: null, reviewedAt: null }));
  assert.equal(bare.reviewedByLabel, 'Revisada por Sistema');
  assert.equal(bare.reviewReason, null);
  assert.equal(bare.reviewedAtLabel, null);
});

test('adapter: filtros a parámetros con días locales como Instant y validaciones', () => {
  const params = toListParams({ state: 'OPEN', type: 'NEW_DEVICE', userId: ' 5 ', from: '2026-10-01', to: '2026-10-02' }, 2, 20);
  assert.deepEqual(params, {
    page: 2, size: 20, state: 'OPEN', type: 'NEW_DEVICE', userId: 5,
    from: new Date(2026, 9, 1).toISOString(), to: new Date(2026, 9, 3).toISOString(),
  });
  assert.deepEqual(toListParams({ ...EMPTY_ALERT_FILTERS, state: 'x', type: 'y', userId: '0' }, 0, 20), { page: 0, size: 20 });
  assert.match(filterError({ ...EMPTY_ALERT_FILTERS, userId: '-3' }) ?? '', /ID de usuario/);
  assert.match(filterError({ ...EMPTY_ALERT_FILTERS, from: '2026-10-05', to: '2026-10-01' }) ?? '', /no puede ser anterior/);
  assert.equal(filterError({ ...EMPTY_ALERT_FILTERS, from: '2026-10-05', to: '2026-10-05' }), null);
});

// ---------- Service ----------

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

test('service: list envía solo los parámetros de la lista blanca', async () => {
  await withAdapter(config => reply(config, { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }), async calls => {
    await securityAlertsService.list({
      page: -1, size: 500, state: 'RARO', type: 'minusculas', userId: 0, from: '2026-10-01T05:00:00.000Z', to: '2026-10-02T05:00:00.000Z', evil: 'x',
    } as never);
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/management/security-alerts');
    assert.deepEqual(calls[0].params, { from: '2026-10-01T05:00:00.000Z', to: '2026-10-02T05:00:00.000Z' });
  });
});

test('service: review valida sin red el id, el estado y el motivo', async () => {
  await withAdapter(config => reply(config, alert()), async calls => {
    for (const id of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
      await assert.rejects(securityAlertsService.review(id, { state: 'REVIEWED', reason: 'ok' }), SecurityAlertValidationError);
    }
    await assert.rejects(securityAlertsService.review(1, { state: 'OPEN' as never, reason: 'ok' }), SecurityAlertValidationError);
    await assert.rejects(securityAlertsService.review(1, { state: 'REVIEWED', reason: '   ' }), SecurityAlertValidationError);
    await assert.rejects(securityAlertsService.review(1, { state: 'REVIEWED', reason: 'a'.repeat(1001) }), SecurityAlertValidationError);
    assert.deepEqual(calls, [], 'no hubo ninguna petición');
  });
});

test('service: review rechaza sin red un motivo con forma de JWT', async () => {
  const fakeJwt = 'eyJfalso.falso.falso';
  await withAdapter(config => reply(config, alert()), async calls => {
    await assert.rejects(securityAlertsService.review(1, { state: 'REVIEWED', reason: 'Pegué esto por error: ' + fakeJwt }),
      (error: unknown) => error instanceof SecurityAlertValidationError && error.message === 'El motivo no puede contener tokens de acceso.');
    assert.deepEqual(calls, []);
    await securityAlertsService.review(1, { state: 'REVIEWED', reason: 'Texto con eyJ suelto y sin puntos.' });
    assert.equal(calls.length, 1);
  });
});

test('service: review envía POST con solo state y reason recortado, y acepta 1000 caracteres', async () => {
  await withAdapter(config => reply(config, alert({ state: 'DISMISSED' })), async calls => {
    await securityAlertsService.review(7, { state: 'DISMISSED', reason: '  Motivo claro  ', extra: 1 } as never);
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/v1/management/security-alerts/7/review');
    assert.deepEqual(JSON.parse(calls[0].data as string), { state: 'DISMISSED', reason: 'Motivo claro' });
    await securityAlertsService.review(7, { state: 'REVIEWED', reason: ` ${'a'.repeat(1000)} ` });
    assert.equal(JSON.parse(calls[1].data as string).reason.length, 1000);
  });
});

test('service: mensajes por estado y nunca el message del backend', async () => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const expected: Array<[number, string]> = [
    [400, 'Revisa los filtros e intenta nuevamente.'], [401, 'Tu sesión expiró. Vuelve a iniciar sesión.'],
    [403, 'No tienes permiso para consultar alertas de seguridad.'], [404, 'La alerta ya no está disponible.'],
    [409, 'Otra persona ya revisó esta alerta.'],
  ];
  for (const [status, message] of expected) assert.equal(securityAlertErrorMessage(httpError(config, status)), message);
  // Al revisar, los mensajes dependen de la acción.
  assert.equal(securityAlertErrorMessage(httpError(config, 400), 'review'), 'Revisa el motivo y el estado de la revisión.');
  assert.equal(securityAlertErrorMessage(httpError(config, 403), 'review'), 'No tienes permiso para revisar alertas de seguridad.');
  assert.equal(securityAlertErrorMessage(httpError(config, 409), 'review'), 'Otra persona ya revisó esta alerta.');
  assert.equal(securityAlertErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK', config)), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  for (const status of [500, 502]) assert.ok(!securityAlertErrorMessage(httpError(config, status)).includes('PRIVATE'));
  assert.equal(securityAlertErrorMessage(new SecurityAlertValidationError('Mensaje local.')), 'Mensaje local.');
});

// ---------- Mock del backend ----------

function mockBackend(store: MockStore = withUsagePolicyAccepted(createMockStore())) {
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken('admin@demo.local', 'ADMINISTRADOR');
  return (config: InternalAxiosRequestConfig) => mock({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
}

test('mock: lista ordenada por fecha, filtros, validaciones y revisión con 400, 404 y 409', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  await withAdapter(mockBackend(store), async () => {
    const all = await securityAlertsService.list({});
    assert.deepEqual(all.content.map(a => a.id), [6, 5, 4, 3, 2, 1]);
    assert.equal(new Set(all.content.map(a => a.type)).size >= 6, true);
    assert.deepEqual((await securityAlertsService.list({ state: 'OPEN' })).content.map(a => a.id), [6, 5, 2, 1]);
    assert.deepEqual((await securityAlertsService.list({ userId: 2 })).content.map(a => a.id), [6, 2]);
    assert.deepEqual((await securityAlertsService.list({ from: '2026-10-19T00:00:00Z', to: '2026-10-20T15:05:00Z' })).content.map(a => a.id), [5]);
    assert.equal((await securityAlertsService.list({ page: 1, size: 4 })).content.length, 2);
    await assert.rejects(httpClient.get('/v1/management/security-alerts', { params: { from: '2026-10-20T00:00:00Z', to: '2026-10-19T00:00:00Z' } }), /400/);
    await assert.rejects(httpClient.get('/v1/management/security-alerts', { params: { size: 101 } }), /400/);
    await assert.rejects(httpClient.post('/v1/management/security-alerts/999/review', { state: 'OPEN', reason: 'x' }), /400/, 'valida antes del 404');
    await assert.rejects(httpClient.post('/v1/management/security-alerts/999/review', { state: 'REVIEWED', reason: 'x' }), /404/);
    await assert.rejects(httpClient.post('/v1/management/security-alerts/6/review', { state: 'REVIEWED', reason: 'token eyJfalso.falso.falso' }), /400/, 'el mock replica el rechazo de JWT');
    const done = await securityAlertsService.review(6, { state: 'REVIEWED', reason: 'Revisado.' });
    assert.equal(done.state, 'REVIEWED');
    assert.equal(done.reviewedBy, 1);
    await assert.rejects(securityAlertsService.review(6, { state: 'DISMISSED', reason: 'Otra vez.' }), (error: unknown) =>
      (error as AxiosError<{ code: string }>).response?.data.code === 'SECURITY_ALERT_ALREADY_REVIEWED');
  });
});

// ---------- Render ----------

type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
const auth = (role: Auth['role']): Auth => ({
  token: 'synthetic', role, status: 'authenticated', sessionValid: true, login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
});

interface View {
  renderer: ReactTestRenderer;
  calls: InternalAxiosRequestConfig[];
  text: () => string;
  byRole: (role: string) => ReactTestInstance[];
  button: (label: string) => ReactTestInstance | undefined;
  click: (label: string) => Promise<void>;
  settle: () => Promise<void>;
}

async function mount(element: React.ReactElement, role: Auth['role'], adapter: (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>, run: (view: View) => Promise<void>) {
  const globals = ['self', 'document', 'HTMLElement'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const doc = { activeElement: null as unknown, body: { style: { overflow: '' } }, getElementById: () => null };
  class Element { focus() { doc.activeElement = this; } querySelectorAll() { return []; } }
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Element });
  let renderer!: ReactTestRenderer;
  await withAdapter(adapter, async calls => {
    try {
      await act(async () => { renderer = create(<AuthContext.Provider value={auth(role)}>{element}</AuthContext.Provider>); });
      const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); }); };
      await settle();
      const button = (label: string) => renderer.root.findAllByType('button').find(node => text(node) === label);
      await run({
        renderer, calls, text: () => text(renderer.root), settle, button,
        byRole: name => renderer.root.findAll(node => node.props.role === name),
        click: async label => { const node = button(label); assert.ok(node, label); await act(async () => { node.props.onClick(); }); await settle(); },
      });
    } finally {
      if (renderer) await act(async () => { renderer.unmount(); });
      for (const [name, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
    }
  });
}

const openAlerts = (view: View) => view.click('Alertas de seguridad');

test('ADMINISTRADOR ve las pestañas y la tabla de alertas con la fixture, sin datos técnicos', async () => {
  await mount(<VistaAuditoria />, 'ADMINISTRADOR', mockBackend(), async view => {
    assert.deepEqual(view.byRole('tab').map(text), ['Eventos', 'Alertas de seguridad']);
    assert.equal(view.byRole('tablist').length, 1);
    assert.equal(view.byRole('tabpanel').length, 1);
    await openAlerts(view);
    const t = view.text();
    for (const expected of ['Fecha', 'Usuario', 'Tipo', 'Evidencia', 'Estado', 'Acción', 'Cambios masivos de notas', '21 cambios en 10 min (umbral 20)',
      'Abierta', 'Revisada', 'Descartada', 'Revisada por Usuario #1', 'La persona olvidó su contraseña; se le restableció el acceso.']) {
      assert.ok(t.includes(expected), expected);
    }
    for (const forbidden of ['MASS_GRADES', 'OPEN', 'REVIEWED', 'DISMISSED', '2026-10-20T15:05', '{"count"']) assert.ok(!t.includes(forbidden), forbidden);
    assert.equal(view.renderer.root.findAll(node => String(node.props['aria-label'] ?? '').startsWith('Revisar alerta')).length, 4, 'solo las abiertas tienen «Revisar»');
  });
});

test('las pestañas se manejan con el teclado (flechas, Inicio y Fin)', async () => {
  await mount(<VistaAuditoria />, 'ADMINISTRADOR', mockBackend(), async view => {
    const events = () => view.byRole('tab')[0];
    const alerts = () => view.byRole('tab')[1];
    assert.equal(events().props['aria-selected'], true);
    assert.equal(events().props.tabIndex, 0);
    assert.equal(alerts().props.tabIndex, -1);
    await act(async () => { events().props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }); });
    await view.settle();
    assert.equal(alerts().props['aria-selected'], true);
    await act(async () => { alerts().props.onKeyDown({ key: 'Home', preventDefault() {} }); });
    assert.equal(events().props['aria-selected'], true);
    await act(async () => { events().props.onKeyDown({ key: 'End', preventDefault() {} }); });
    assert.equal(alerts().props['aria-selected'], true);
  });
});

test('el motivo de una revisión se muestra como texto, nunca como HTML', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const payload = '<img src=x onerror=alert(1)><script>alert(1)</script>';
  store.securityAlerts.find(a => a.id === 4)!.reviewReason = payload;
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', mockBackend(store), async view => {
    assert.ok(view.text().includes(payload));
    assert.equal(view.renderer.root.findAll(node => node.type === 'script' || node.type === 'img').length, 0);
    assert.ok(!JSON.stringify(view.renderer.toJSON()).includes('dangerouslySetInnerHTML'));
  });
});

test('estado de error con Reintentar, y luego la lista', async () => {
  let fail = true;
  const backend = mockBackend();
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', config => (fail ? Promise.reject(httpError(config, 500)) : backend(config)), async view => {
    assert.ok(view.text().includes('No se pudieron cargar las alertas. Intenta nuevamente.'));
    assert.ok(!view.text().includes('PRIVATE'));
    fail = false;
    await view.click('Reintentar');
    assert.ok(view.text().includes('Cambios masivos de notas'));
  });
});

test('estado vacío', async () => {
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', config => reply(config, { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }), async view => {
    assert.ok(view.text().includes('No hay alertas para los filtros seleccionados.'));
  });
});

test('estado 403 del backend sin botón Reintentar', async () => {
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', config => Promise.reject(httpError(config, 403)), async view => {
    assert.ok(view.text().includes('No tienes permiso para consultar alertas de seguridad.'));
    assert.equal(view.button('Reintentar'), undefined);
  });
});

test('DIRECTIVO no ve la vista ni la pestaña y no se llama a ningún servicio', async () => {
  await mount(<VistaAuditoria />, 'DIRECTIVO', mockBackend(), async view => {
    assert.ok(view.text().includes('Acceso no autorizado'));
    assert.equal(view.byRole('tab').length, 0);
    assert.ok(!view.text().includes('Alertas de seguridad'));
    assert.deepEqual(view.calls, []);
  });
  await mount(<AlertasSeguridad />, 'DIRECTIVO', mockBackend(), async view => {
    assert.ok(view.text().includes('No tienes permiso para consultar alertas de seguridad.'));
    assert.deepEqual(view.calls, []);
  });
});

test('el hook no revisa sin permiso de revisión ni consulta sin permiso de lectura', async () => {
  let latest!: UseSecurityAlerts;
  function Probe({ read, review }: { read: boolean; review: boolean }) { latest = useSecurityAlerts(read, review); return null; }
  await mount(<Probe read={false} review={false} />, 'DIRECTIVO', mockBackend(), async view => {
    assert.deepEqual(view.calls, []);
    const outcome = await latest.review(6, 'REVIEWED', 'Motivo');
    assert.equal(outcome.ok, false);
    assert.deepEqual(view.calls, []);
  });
  await mount(<Probe read review={false} />, 'ADMINISTRADOR', mockBackend(), async view => {
    assert.equal(view.calls.length, 1);
    assert.equal((await latest.review(6, 'REVIEWED', 'Motivo')).ok, false);
    assert.equal(view.calls.length, 1);
  });
});

const dialogOf = (view: View) => view.byRole('dialog')[0];
async function openReview(view: View) {
  const first = view.renderer.root.findAll(node => String(node.props['aria-label'] ?? '').startsWith('Revisar alerta'))[0];
  await act(async () => { first.props.onClick(); });
  assert.ok(dialogOf(view), 'se abrió el diálogo');
}
async function fillReason(view: View, value: string) {
  await act(async () => { dialogOf(view).findByType('textarea').props.onChange({ target: { value } }); });
}
async function submit(view: View) {
  await act(async () => { dialogOf(view).findByType('form').props.onSubmit({ preventDefault() {} }); });
  await view.settle();
}

test('revisión correcta: POST con state y motivo, cierra el diálogo y recarga la lista', async () => {
  const backend = mockBackend();
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', backend, async view => {
    await openReview(view);
    const t = text(dialogOf(view));
    for (const expected of ['Marcar como revisada', 'Descartar', 'Motivo', '0/1000', 'irreversible', 'Guardar revisión']) assert.ok(t.includes(expected), expected);
    assert.equal(dialogOf(view).findByType('textarea').props.maxLength, 1000);
    await fillReason(view, 'Se confirmó con la dirección.');
    assert.ok(text(dialogOf(view)).includes('29/1000'));
    await submit(view);
    const posts = view.calls.filter(c => c.method === 'post');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/v1/management/security-alerts/6/review');
    assert.deepEqual(JSON.parse(posts[0].data as string), { state: 'REVIEWED', reason: 'Se confirmó con la dirección.' });
    assert.equal(view.byRole('dialog').length, 0);
    assert.equal(view.calls.filter(c => c.method === 'get').length, 2, 'recargó la lista');
    assert.ok(view.text().includes('Se confirmó con la dirección.'));
  });
});

test('doble envío: una sola petición mientras se guarda y el botón queda deshabilitado', async () => {
  const backend = mockBackend();
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', async config => { if (config.method === 'post') await new Promise(r => setTimeout(r, 20)); return backend(config); }, async view => {
    await openReview(view);
    await fillReason(view, 'Motivo válido.');
    const form = dialogOf(view).findByType('form');
    await act(async () => { form.props.onSubmit({ preventDefault() {} }); form.props.onSubmit({ preventDefault() {} }); });
    const save = dialogOf(view).findAllByType('button').find(b => text(b).includes('Guardando') || text(b) === 'Guardar revisión')!;
    assert.equal(save.props.disabled, true);
    await view.settle();
    assert.equal(view.calls.filter(c => c.method === 'post').length, 1);
  });
});

test('revisión con 400: muestra el mensaje local y conserva el diálogo', async () => {
  const backend = mockBackend();
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', config => (config.method === 'post' ? Promise.reject(httpError(config, 400)) : backend(config)), async view => {
    await openReview(view);
    await fillReason(view, 'Motivo');
    await submit(view);
    assert.ok(text(dialogOf(view)).includes('Revisa el motivo y el estado de la revisión.'));
    assert.ok(!view.text().includes('PRIVATE'));
    assert.equal(view.calls.filter(c => c.method === 'get').length, 1);
  });
});

test('revisión con 409: avisa que otra persona ya la revisó y recarga la lista', async () => {
  const backend = mockBackend();
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', config => (config.method === 'post' ? Promise.reject(httpError(config, 409, { code: 'SECURITY_ALERT_ALREADY_REVIEWED' })) : backend(config)), async view => {
    await openReview(view);
    await fillReason(view, 'Motivo');
    await submit(view);
    assert.ok(text(dialogOf(view)).includes('Otra persona ya revisó esta alerta.'));
    assert.equal(view.calls.filter(c => c.method === 'get').length, 2, 'recargó tras el 409');
  });
});

test('motivo vacío o solo espacios no sale a la red', async () => {
  await mount(<AlertasSeguridad />, 'ADMINISTRADOR', mockBackend(), async view => {
    await openReview(view);
    await fillReason(view, '    ');
    await submit(view);
    assert.equal(view.calls.filter(c => c.method === 'post').length, 0);
    assert.ok(text(dialogOf(view)).includes('El motivo debe tener entre 1 y 1000 caracteres.'));
  });
});
