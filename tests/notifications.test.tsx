import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { NotificationBell } from '../src/components/notifications';
import VistaNotificaciones from '../feature/padre/vistas/avisos/vistaNotificaciones';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { mockNotificationId } from '../src/mocks/http/fixtures/notifications';
import { createMockToken, MOCK_USERS } from '../src/mocks/http/mockAuth';
import { NOTIFICATIONS_CHANGED_EVENT, NOTIFICATIONS_POLL_MS } from '../src/hooks/useNotifications';
import { httpError, okResponse } from './helpers/authHarness';
import type { BackendRole } from '../src/types';
import type { NotificationResponse } from '../src/types/notificationsApi';

// FRONT #185 (RFC-026): campana, panel y vista de notificaciones con los fixtures de cada portal. Datos ficticios, sin red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
const auth = (role: BackendRole | null): Auth => ({
  token: role ? 'synthetic-token' : null, role, status: 'authenticated', sessionValid: true, passwordChangeRequired: false,
  login() {}, logout() {}, validateSession: () => true, isSessionPhysicallyValid: () => true,
} as Auth);

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');
const EMAIL = Object.fromEntries(Object.entries(MOCK_USERS).map(([email, role]) => [role, email])) as Record<BackendRole, string>;

type Override = (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse> | undefined;
interface Harness { focused: { count: number }; renderer: ReactTestRenderer; calls: InternalAxiosRequestConfig[]; dom: EventTarget; stop: () => void }

/** Monta el nodo con sesión, `document`/`window` mínimos y el mock del backend; `override` puede responder o lanzar antes que el mock. */
async function mount(node: React.ReactNode, role: BackendRole | null, override?: Override): Promise<Harness> {
  const names = ['window', 'document', 'localStorage'];
  const saved = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const dom = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  const originalAdapter = httpClient.defaults.adapter;
  const calls: InternalAxiosRequestConfig[] = [];
  const mock = createMockAdapter({ latencyMs: 0, store: withUsagePolicyAccepted(createMockStore()) });
  const token = role ? createMockToken(EMAIL[role], role) : null;
  httpClient.defaults.adapter = async config => {
    calls.push(config);
    const custom = override?.(config);
    if (custom) return custom;
    return mock(token ? { ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) } : config);
  };
  let renderer!: ReactTestRenderer;
  const focused = { count: 0 };
  // Los refs simulados: nada contiene el clic (está fuera) y se cuenta el foco devuelto al botón.
  const createNodeMock = () => ({ contains: () => false, focus: () => { focused.count++; } });
  await act(async () => { renderer = create(<AuthContext.Provider value={role ? auth(role) : undefined}>{node}</AuthContext.Provider>, { createNodeMock }); });
  await settle();
  const stop = () => {
    act(() => renderer.unmount());
    httpClient.defaults.adapter = originalAdapter;
    for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  };
  return { focused, renderer, calls, dom, stop };
}

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); };
const trigger = (h: Harness) => h.renderer.root.findAllByType('button')[0];
const click = async (node: ReactTestInstance) => { await act(async () => { node.props.onClick(); }); await settle(); };
const buttonNamed = (h: Harness, label: string) => h.renderer.root.findAll(n => n.type === 'button' && text(n).trim() === label)[0];
const listed = (h: Harness) => h.renderer.root.findAllByType('li');
const params = (config: InternalAxiosRequestConfig) => config.params as { page: number; size: number; unreadOnly: boolean };
const isCounter = (config: InternalAxiosRequestConfig) => config.method === 'get' && params(config).unreadOnly === true && params(config).size === 1;

const BELL = <NotificationBell />;
const bell = (h: Harness) => trigger(h).props['aria-label'] as string;
const badge = (h: Harness) => h.renderer.root.findAll(n => n.type === 'span' && n.props['aria-hidden'] === 'true' && /^(\d|9\+)/.test(text(n))).map(text)[0];

// ---------- Campana y panel por portal ----------

test('campana de cada portal: contador del fixture, aria-label con el número y bandeja del rol', async () => {
  const expected: Array<[BackendRole, string, string | undefined, string[]]> = [
    ['APODERADO', 'Notificaciones: 3 sin leer', '3', ['Asistencia registrada', 'Incidencia registrada', 'Justificación revisada', 'Libreta publicada']],
    ['ESTUDIANTE', 'Notificaciones: 2 sin leer', '2', ['Nueva actividad publicada', 'Nuevo material publicado', 'Libreta publicada']],
    ['DOCENTE', 'Notificaciones: 1 sin leer', '1', ['Plazo de notas próximo', 'Justificación revisada']],
    ['ADMINISTRADOR', 'Notificaciones: 1 sin leer', '1', ['Alerta de seguridad']],
    ['DIRECTIVO', 'Notificaciones', undefined, ['Justificación revisada']],
  ];
  for (const [role, label, count, titles] of expected) {
    const h = await mount(BELL, role);
    try {
      assert.equal(bell(h), label, role);
      assert.equal(badge(h), count, role);
      assert.equal(trigger(h).props['aria-expanded'], false);
      assert.ok(h.calls.every(isCounter), 'cerrada solo consulta el contador');
      await click(trigger(h));
      assert.equal(trigger(h).props['aria-expanded'], true);
      const shown = listed(h).map(li => text(li));
      assert.equal(shown.length, titles.length, role);
      titles.forEach((title, i) => assert.ok(shown[i].includes(title), `${role}: ${shown[i]}`));
      const all = shown.join(' ');
      assert.ok(!/7a110000|[A-Z]+_[A-Z_]+|\d{4}-\d\d-\d\dT/.test(all), `${role} no muestra ids, enums ni ISO: ${all}`);
    } finally { h.stop(); }
  }
});

test('el contador usa unreadOnly=true y size=1, y al abrir se pide la primera página de 20', async () => {
  const h = await mount(BELL, 'APODERADO');
  try {
    assert.deepEqual(params(h.calls[0]), { page: 0, size: 1, unreadOnly: true });
    await click(trigger(h));
    assert.ok(h.calls.some(c => params(c).size === 20 && params(c).page === 0 && params(c).unreadOnly === false));
  } finally { h.stop(); }
});

test('contador «9+» desde 10 pendientes y aria-label con el número exacto', async () => {
  const h = await mount(BELL, 'APODERADO', config => (isCounter(config) ? okResponse(config, { content: [], page: 0, size: 1, totalElements: 25, totalPages: 25 }) : undefined));
  try {
    assert.equal(badge(h), '9+');
    assert.equal(bell(h), 'Notificaciones: 25 sin leer');
  } finally { h.stop(); }
});

test('sin permiso (sin sesión) no se muestra la campana ni se consulta nada', async () => {
  const h = await mount(BELL, null);
  try {
    assert.equal(h.renderer.root.findAllByType('button').length, 0);
    assert.equal(h.calls.length, 0);
  } finally { h.stop(); }
});

test('Escape cierra el panel, y un clic fuera también', async () => {
  const h = await mount(BELL, 'DOCENTE');
  try {
    await click(trigger(h));
    assert.equal(trigger(h).props['aria-expanded'], true);
    await act(async () => { h.dom.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' })); });
    assert.equal(trigger(h).props['aria-expanded'], false);
    assert.equal(listed(h).length, 0);
    assert.equal(h.focused.count, 1, 'el foco vuelve al botón');
    await click(trigger(h));
    await act(async () => { h.dom.dispatchEvent(new Event('mousedown')); });
    assert.equal(trigger(h).props['aria-expanded'], false);
  } finally { h.stop(); }
});

// ---------- Estados ----------

test('vacío: sin notificaciones y sin no leídas', async () => {
  const empty = (config: InternalAxiosRequestConfig) => okResponse(config, { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
  const h = await mount(BELL, 'DIRECTIVO', empty);
  try {
    await click(trigger(h));
    assert.ok(text(h.renderer.root).includes('No tienes notificaciones'));
    await click(buttonNamed(h, 'No leídas'));
    assert.ok(text(h.renderer.root).includes('No tienes notificaciones sin leer'));
  } finally { h.stop(); }
});

test('error con «Reintentar»: vuelve a pedir y muestra la lista', async () => {
  let failing = true;
  const h = await mount(BELL, 'APODERADO', config => {
    if (failing && !isCounter(config)) throw httpError(config, 500, { message: 'DETALLE PRIVADO' });
    return undefined;
  });
  try {
    await click(trigger(h));
    const out = text(h.renderer.root);
    assert.ok(out.includes('No se pudieron cargar las notificaciones. Intenta nuevamente.'), out);
    assert.ok(!out.includes('PRIVADO'));
    failing = false;
    await click(buttonNamed(h, 'Reintentar'));
    assert.equal(listed(h).length, 4);
  } finally { h.stop(); }
});

test('403: acceso denegado en la lista y el contador deja de consultar', async () => {
  const h = await mount(BELL, 'APODERADO', config => { throw httpError(config, 403, { error: 'Forbidden' }); });
  try {
    assert.equal(bell(h), 'Notificaciones');
    const before = h.calls.length;
    await click(trigger(h));
    assert.ok(text(h.renderer.root).includes('No tienes permiso para ver tus notificaciones.'));
    assert.equal(h.calls.slice(before).filter(isCounter).length, 0, 'tras el primer 403 el contador no vuelve a consultar');
    await click(buttonNamed(h, 'Todas'));
    assert.equal(h.calls.slice(before).filter(isCounter).length, 0);
  } finally { h.stop(); }
});

// ---------- Marcar como leída ----------

test('marcar como leída: la marca es optimista, el contador baja y el clic no navega', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const h = await mount(BELL, 'APODERADO');
  const original = httpClient.defaults.adapter!;
  httpClient.defaults.adapter = async config => { if (config.method === 'patch') await gate; return (original as (c: InternalAxiosRequestConfig) => Promise<AxiosResponse>)(config); };
  try {
    await click(trigger(h));
    const first = () => listed(h)[0];
    assert.ok(text(first()).includes('Sin leer'));
    await act(async () => { first().findByType('button').props.onClick(); });
    assert.ok(!text(first()).includes('Sin leer'), 'se ve leída antes de la respuesta');
    assert.equal(bell(h), 'Notificaciones: 2 sin leer');
    release();
    await settle();
    assert.equal(h.calls.filter(c => c.method === 'patch').length, 1);
    assert.equal(h.calls.find(c => c.method === 'patch')!.url, `/v1/me/notifications/${mockNotificationId(1, 1)}/read`);
    assert.equal(bell(h), 'Notificaciones: 2 sin leer', 'el contador del servidor coincide');
    // Una notificación ya leída no vuelve a llamar al backend.
    await act(async () => { first().findByType('button').props.onClick(); });
    assert.equal(h.calls.filter(c => c.method === 'patch').length, 1);
  } finally { h.stop(); }
});

test('marcar como leída: si falla se revierte, vuelve el contador y se avisa', async () => {
  const h = await mount(BELL, 'APODERADO', config => { if (config.method === 'patch') throw httpError(config, 500, { message: 'DETALLE PRIVADO' }); return undefined; });
  try {
    await click(trigger(h));
    await act(async () => { listed(h)[0].findByType('button').props.onClick(); });
    await settle();
    assert.ok(text(listed(h)[0]).includes('Sin leer'), 'vuelve a sin leer');
    assert.equal(bell(h), 'Notificaciones: 3 sin leer');
    const out = text(h.renderer.root);
    assert.ok(out.includes('No se pudo marcar la notificación como leída. Intenta nuevamente.'), out);
    assert.ok(!out.includes('PRIVADO'));
  } finally { h.stop(); }
});

test('marcar como leída: un 404 NOTIFICATION_NOT_FOUND retira la notificación y lo explica', async () => {
  const h = await mount(BELL, 'APODERADO', config => {
    if (config.method === 'patch') throw httpError(config, 404, { code: 'NOTIFICATION_NOT_FOUND', message: 'DETALLE PRIVADO' });
    return undefined;
  });
  try {
    await click(trigger(h));
    await act(async () => { listed(h)[0].findByType('button').props.onClick(); });
    await settle();
    assert.equal(listed(h).length, 3);
    assert.ok(text(h.renderer.root).includes('La notificación ya no está disponible.'));
  } finally { h.stop(); }
});

// ---------- Cargar más y filtro ----------

function inbox(total: number): NotificationResponse[] {
  return Array.from({ length: total }, (_, i) => ({
    id: mockNotificationId(7, i + 1), type: 'ACTIVITY_PUBLISHED', priority: 'LOW', title: `Aviso ${i + 1}`, body: 'Texto del colegio.',
    createdAt: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(), readAt: null, resource: null,
  }));
}
const paged = (config: InternalAxiosRequestConfig, all: NotificationResponse[]) => {
  const { page, size } = params(config);
  return okResponse(config, { content: all.slice(page * size, page * size + size), page, size, totalElements: all.length, totalPages: Math.ceil(all.length / size) });
};

test('«Cargar más» pide la página siguiente, agrega sin duplicar y desaparece al terminar', async () => {
  const all = inbox(25);
  const h = await mount(BELL, 'APODERADO', config => (config.method === 'get' ? paged(config, all) : undefined));
  try {
    await click(trigger(h));
    assert.equal(listed(h).length, 20);
    await click(buttonNamed(h, 'Cargar más'));
    assert.equal(listed(h).length, 25);
    assert.equal(new Set(listed(h).map(li => text(li))).size, 25);
    assert.ok(h.calls.some(c => params(c).page === 1 && params(c).size === 20));
    assert.equal(buttonNamed(h, 'Cargar más'), undefined);
  } finally { h.stop(); }
});

test('«Cargar más» con error conserva la lista y muestra el aviso', async () => {
  const all = inbox(25);
  const h = await mount(BELL, 'APODERADO', config => {
    if (config.method !== 'get') return undefined;
    if (params(config).page === 1) throw httpError(config, 500, { message: 'DETALLE PRIVADO' });
    return paged(config, all);
  });
  try {
    await click(trigger(h));
    await click(buttonNamed(h, 'Cargar más'));
    assert.equal(listed(h).length, 20);
    assert.ok(text(h.renderer.root).includes('No se pudieron cargar las notificaciones. Intenta nuevamente.'));
    assert.ok(buttonNamed(h, 'Cargar más'), 'se puede reintentar');
  } finally { h.stop(); }
});

test('sondeo: cada 60 s con la pestaña visible, no con la oculta, y se detiene ante un 401', async () => {
  const intervals: Array<() => void> = [];
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  Object.assign(globalThis, {
    setInterval: ((fn: () => void, ms: number) => { if (ms === NOTIFICATIONS_POLL_MS) { intervals.push(fn); return intervals.length; } return realSet(fn, ms); }) as typeof setInterval,
    clearInterval: ((id: number) => { if (typeof id === 'number' && id <= intervals.length) intervals[id - 1] = () => {}; else realClear(id); }) as typeof clearInterval,
  });
  let status = 200;
  const h = await mount(BELL, 'APODERADO', config => { if (status !== 200 && isCounter(config)) throw httpError(config, status, {}); return undefined; });
  try {
    assert.equal(intervals.length, 1);
    const count = () => h.calls.filter(isCounter).length;
    const base = count();
    await act(async () => { intervals[0](); });
    await settle();
    assert.equal(count(), base + 1);
    Object.assign(h.dom, { visibilityState: 'hidden' });
    await act(async () => { intervals[0](); });
    await settle();
    assert.equal(count(), base + 1, 'oculta: no consulta');
    Object.assign(h.dom, { visibilityState: 'visible' });
    status = 401;
    await act(async () => { intervals[0](); });
    await settle();
    assert.equal(count(), base + 2);
    status = 200;
    await act(async () => { intervals[0](); });
    await act(async () => { h.dom.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT)); });
    await settle();
    assert.equal(count(), base + 2, 'tras un 401 no vuelve a consultar');
  } finally {
    h.stop();
    Object.assign(globalThis, { setInterval: realSet, clearInterval: realClear });
  }
});

/** Backend con estado: «No leídas» achica el conjunto al marcar (como el real) y la lista de «Todas» no cambia de tamaño. */
function statefulInbox(all: NotificationResponse[], hold?: () => Promise<void> | undefined): { read: Set<string>; override: Override } {
  const read = new Set<string>();
  const override: Override = config => {
    if (config.method === 'patch') { read.add(String(config.url).split('/')[4]); return okResponse(config, undefined, 204); }
    const unreadOnly = params(config).unreadOnly;
    const rows = all.filter(n => !unreadOnly || !read.has(n.id)).map(n => ({ ...n, readAt: read.has(n.id) ? new Date().toISOString() : null }));
    const { page, size } = params(config);
    const response = okResponse(config, { content: rows.slice(page * size, page * size + size), page, size, totalElements: rows.length, totalPages: Math.ceil(rows.length / size) });
    const wait = size > 1 ? hold?.() : undefined;
    return wait ? wait.then(() => response) : response;
  };
  return { read, override };
}

test('«Cargar más» con «No leídas» tras marcar una: ninguna no leída queda sin mostrarse', async () => {
  const all = inbox(25);
  const { override } = statefulInbox(all);
  const h = await mount(BELL, 'APODERADO', override);
  try {
    await click(trigger(h));
    await click(buttonNamed(h, 'No leídas'));
    assert.equal(listed(h).length, 20);
    await act(async () => { listed(h)[0].findByType('button').props.onClick(); });
    await settle();
    await click(buttonNamed(h, 'Cargar más'));
    const shown = listed(h).map(li => text(li));
    assert.equal(shown.length, 25, 'la marcada sigue visible y las 24 no leídas aparecen');
    for (let i = 1; i <= 25; i++) assert.ok(shown.some(t => new RegExp(String.raw`Aviso ${i}(?!d)`).test(t)), `falta Aviso ${i}`);
    assert.equal(shown.filter(t => t.includes('Sin leer')).length, 24);
    const more = h.calls.filter(c => c.method === 'get' && params(c).unreadOnly && params(c).size > 1).pop()!;
    assert.equal(params(more).page * params(more).size, 19, 'la petición empieza en el desplazamiento real del servidor');
    assert.equal(buttonNamed(h, 'Cargar más'), undefined);
  } finally { h.stop(); }
});

test('una recarga anterior a la marca no revive como sin leer la notificación marcada', async () => {
  const all = inbox(3);
  let release: (() => void) | undefined;
  let holding = false;
  const { override } = statefulInbox(all, () => (holding ? new Promise<void>(resolve => { release = resolve; }) : undefined));
  // La respuesta retenida es anterior a la marca: el servidor aún no la tenía leída.
  const stale = (config: InternalAxiosRequestConfig) => (holding && config.method === 'get' && params(config).size > 1 ? paged(config, all) : override(config));
  const h = await mount(BELL, 'APODERADO', config => {
    const reply = stale(config);
    return holding && config.method === 'get' && params(config).size > 1 ? new Promise<AxiosResponse>(resolve => { release = () => resolve(reply as AxiosResponse); }) : reply;
  });
  try {
    await click(trigger(h));
    await click(trigger(h)); // cierra
    holding = true;
    await click(trigger(h)); // reabre: recarga retenida, se sigue viendo lo anterior
    assert.equal(listed(h).length, 3);
    await act(async () => { listed(h)[0].findByType('button').props.onClick(); });
    await settle();
    holding = false;
    await act(async () => { release!(); });
    await settle();
    assert.ok(!text(listed(h)[0]).includes('Sin leer'), 'sigue leída tras la respuesta anterior');
    assert.equal(listed(h).filter(li => text(li).includes('Sin leer')).length, 2);
  } finally { h.stop(); }
});

test('cambiar de filtro cancela «Cargar más» y no deja el botón bloqueado', async () => {
  const all = inbox(25);
  let release: (() => void) | undefined;
  let holdSecondPage = false;
  const h = await mount(BELL, 'APODERADO', config => {
    if (config.method !== 'get') return undefined;
    const response = paged(config, all);
    if (holdSecondPage && params(config).page === 1 && params(config).size === 20) return new Promise<AxiosResponse>(resolve => { release = () => resolve(response); });
    return response;
  });
  try {
    await click(trigger(h));
    holdSecondPage = true;
    await act(async () => { buttonNamed(h, 'Cargar más').props.onClick(); });
    assert.ok(buttonNamed(h, 'Cargando…').props.disabled);
    await click(buttonNamed(h, 'No leídas'));
    const more = buttonNamed(h, 'Cargar más');
    assert.ok(more && !more.props.disabled, 'el botón queda libre tras el cambio de filtro');
    await act(async () => { release?.(); });
    await settle();
    assert.equal(listed(h).length, 20, 'la respuesta cancelada no agrega elementos');
  } finally { h.stop(); }
});

test('tras un 403 el sondeo limpia su intervalo', async () => {
  const cleared: number[] = [];
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  let next = 0;
  Object.assign(globalThis, {
    setInterval: ((fn: () => void, ms: number) => (ms === NOTIFICATIONS_POLL_MS ? ++next : realSet(fn, ms))) as typeof setInterval,
    clearInterval: ((id: number) => { if (typeof id === 'number') cleared.push(id); else realClear(id); }) as typeof clearInterval,
  });
  const h = await mount(BELL, 'APODERADO', config => { throw httpError(config, 403, {}); });
  try {
    assert.ok(cleared.includes(1), 'el intervalo se limpió al recibir el 403');
  } finally {
    h.stop();
    Object.assign(globalThis, { setInterval: realSet, clearInterval: realClear });
  }
});

test('el modo página muestra el cuerpo entero y el desplegable lo recorta', async () => {
  const page = await mount(<VistaNotificaciones />, 'APODERADO');
  const drop = await mount(BELL, 'APODERADO');
  try {
    await click(trigger(drop));
    const clamps = (h: Harness) => h.renderer.root.findAll(n => typeof n.type === 'string' && String(n.props.className ?? '').includes('line-clamp-2'));
    assert.equal(clamps(page).length, 0);
    assert.ok(clamps(drop).length > 0);
  } finally { drop.stop(); page.stop(); }
});

// ---------- Vista /padre/avisos ----------

test('vista de notificaciones del apoderado: bandeja completa y filtro «No leídas» con unreadOnly', async () => {
  const h = await mount(<VistaNotificaciones />, 'APODERADO');
  try {
    assert.equal(listed(h).length, 4);
    const out = text(h.renderer.root);
    for (const removed of ['Comunicados', 'Requiere Firma', 'Dirección General', 'Cargando datos del estudiante']) assert.ok(!out.includes(removed), removed);
    assert.ok(h.calls.every(c => params(c).size === 20 && params(c).unreadOnly === false));
    await click(buttonNamed(h, 'No leídas'));
    assert.ok(h.calls.some(c => params(c).unreadOnly === true && params(c).size === 20));
    assert.equal(listed(h).length, 3);
    assert.equal(buttonNamed(h, 'No leídas').props['aria-pressed'], true);
  } finally { h.stop(); }
});

test('vista de notificaciones: sin permiso no consulta y avisa', async () => {
  const h = await mount(<VistaNotificaciones />, null);
  try {
    assert.equal(h.calls.length, 0);
    assert.ok(text(h.renderer.root).includes('No tienes permiso para esta acción.'));
  } finally { h.stop(); }
});
