import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaSupervisionMensajeria from '../feature/admin/vistas/(sistema)/mensajeria/vistaSupervisionMensajeria';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore, type MockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import { FORBIDDEN_ACTION_MESSAGE } from '../src/config/permissions';
import { MOCK_BLOCKED_TERM } from '../src/mocks/http/fixtures/messaging';

// FRONT #188: supervisión de mensajería de la Dirección. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

type Handler = (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>;

function mockBackend(store: MockStore): Handler {
  const adapter = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken('admin@demo.local', 'ADMINISTRADOR');
  return config => adapter({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
}

type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
const auth = (role: Auth['role']): Auth => ({
  token: 'synthetic', role, status: 'authenticated', sessionValid: true, login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
});

interface View {
  renderer: ReactTestRenderer;
  store: MockStore;
  calls: InternalAxiosRequestConfig[];
  text: () => string;
  byRole: (role: string) => ReactTestInstance[];
  buttons: (label: string, scope?: ReactTestInstance) => ReactTestInstance[];
  click: (label: string, index?: number, scope?: ReactTestInstance) => Promise<void>;
  type: (value: string, scope?: ReactTestInstance) => Promise<void>;
  submit: (scope?: ReactTestInstance) => Promise<void>;
  dialog: () => ReactTestInstance | undefined;
  settle: () => Promise<void>;
  rows: () => ReactTestInstance[];
  posts: () => InternalAxiosRequestConfig[];
}

interface MountOptions { role?: Auth['role']; store?: MockStore; wrap?: (inner: Handler) => Handler; focusLog?: string[] }

async function mount(options: MountOptions, run: (view: View) => Promise<void>) {
  const { role = 'ADMINISTRADOR', store = withUsagePolicyAccepted(createMockStore()), wrap, focusLog } = options;
  const globals = ['self', 'document', 'HTMLElement'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const doc = { activeElement: null as unknown, body: { style: { overflow: '' } }, getElementById: () => null };
  class Element { focus() { doc.activeElement = this; } querySelectorAll() { return []; } }
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Element });
  const original = httpClient.defaults.adapter;
  const calls: InternalAxiosRequestConfig[] = [];
  const inner = mockBackend(store);
  const handler = wrap ? wrap(inner) : inner;
  httpClient.defaults.adapter = async config => { calls.push(config); return handler(config); };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<AuthContext.Provider value={auth(role)}><VistaSupervisionMensajeria /></AuthContext.Provider>,
      focusLog ? { createNodeMock: element => ({ focus: () => { focusLog.push(String(element.type)); } }) } : undefined); });
    const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); }); };
    await settle();
    const dialog = () => renderer.root.findAll(node => node.props.role === 'dialog')[0];
    const buttons = (label: string, scope: ReactTestInstance = renderer.root) => scope.findAllByType('button').filter(node => text(node) === label);
    await run({
      renderer, store, calls, settle, dialog, buttons,
      text: () => text(renderer.root),
      byRole: name => renderer.root.findAll(node => node.props.role === name),
      click: async (label, index = 0, scope) => {
        const node = buttons(label, scope)[index];
        assert.ok(node, `botón «${label}»`);
        await act(async () => { node.props.onClick(); });
        await settle();
      },
      type: async (value, scope = renderer.root) => {
        const field = scope.findAll(node => node.type === 'textarea' || node.type === 'input')[0];
        assert.ok(field, 'campo de texto');
        await act(async () => { field.props.onChange({ target: { value } }); });
      },
      submit: async (scope = renderer.root) => {
        await act(async () => { await scope.findByType('form').props.onSubmit({ preventDefault() {} }); });
        await settle();
      },
      rows: () => renderer.root.findAllByType('tbody').flatMap(body => body.findAllByType('tr')),
      posts: () => calls.filter(call => call.method === 'post'),
    });
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
    for (const [name, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
}

const reads = (view: View, suffix: string) => view.calls.filter(call => call.method === 'get' && call.url === `/v1/management/messaging/${suffix}`);
const noTechnical = (value: string) => {
  for (const forbidden of ['OPEN', 'RESOLVED', 'BLOCKED_TERM', 'MESSAGE_REPORTED', 'DUPLICATE_', '_NOT_FOUND', 'PRIVATE']) assert.ok(!value.includes(forbidden), forbidden);
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(value), 'sin fechas ISO');
};

test('ADMINISTRADOR ve el encabezado, las tres pestañas y los reportes abiertos por defecto, sin datos técnicos', async () => {
  await mount({}, async view => {
    const t = view.text();
    assert.ok(t.includes('Mensajería — Supervisión'));
    for (const label of ['Reportes', 'Alertas', 'Términos', 'Abiertos', 'Resueltos', 'Todos']) assert.equal(view.buttons(label).length, 1, label);
    assert.equal(view.rows().length, 1);
    for (const expected of ['Fecha y hora', 'Reportado por', 'Alumno', 'Motivo del reporte', 'Estado', 'Acciones', 'El mensaje no corresponde a la actividad.', 'Abierto',
      'Carlos Huamán Demo · Docente', 'Luis Arias Demo', 'Leer conversación supervisada', 'Resolver reporte']) {
      assert.ok(t.includes(expected), expected);
    }
    noTechnical(t);
    assert.ok(!t.includes('961'), 'no muestra ids de usuario');
    const headers = view.renderer.root.findAllByType('th');
    assert.deepEqual(headers.map(th => text(th)), ['Fecha y hora', 'Reportado por', 'Alumno', 'Motivo del reporte', 'Estado', 'Acciones']);
    assert.match(headers[5].props.className, /text-right/, 'Acciones alineado con sus botones');
    assert.deepEqual(reads(view, 'reports').map(c => c.params), [{ page: 0, size: 20, status: 'OPEN' }]);
    assert.equal(view.byRole('dialog').length, 0);
    assert.equal(reads(view, 'alerts').length + reads(view, 'terms').length, 0, 'las otras pestañas no piden nada hasta abrirse');
  });
});

for (const role of ['DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'] as const) {
  test(`${role}: aviso sin acceso y ninguna petición`, async () => {
    await mount({ role }, async view => {
      assert.ok(view.text().includes('No tienes acceso a la supervisión de mensajería.'));
      assert.equal(view.byRole('tablist').length, 0);
      assert.deepEqual(view.calls, []);
    });
  });
}

test('error de carga muestra el mensaje en español, sin el del backend, y Reintentar vuelve a pedir', async () => {
  let failing = true;
  await mount({ wrap: inner => config => (failing && /reports$/.test(config.url ?? '') ? Promise.reject(httpError(config, 500)) : inner(config)) }, async view => {
    assert.ok(view.text().includes('No se pudieron cargar los reportes. Intenta nuevamente.'));
    noTechnical(view.text());
    failing = false;
    await view.click('Reintentar');
    assert.equal(view.rows().length, 1);
    assert.equal(reads(view, 'reports').length, 2);
  });
});

test('403 muestra el aviso de permiso sin botón Reintentar', async () => {
  await mount({ wrap: () => config => Promise.reject(httpError(config, 403)) }, async view => {
    assert.ok(view.text().includes(FORBIDDEN_ACTION_MESSAGE));
    assert.equal(view.buttons('Reintentar').length, 0);
  });
});

test('lista vacía por filtro: textos propios de cada filtro', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  store.messaging.reports.length = 0;
  await mount({ store }, async view => {
    assert.ok(view.text().includes('No hay reportes abiertos.'));
    await view.click('Resueltos');
    assert.ok(view.text().includes('No hay reportes resueltos.'));
    await view.click('Todos');
    assert.ok(view.text().includes('No hay reportes de mensajes.'));
  });
});

test('filtros de reportes: Resueltos, Todos y Abiertos envían el status correcto (Todos no lo envía)', async () => {
  await mount({}, async view => {
    await view.click('Resueltos');
    assert.equal(view.rows().length, 1);
    assert.ok(view.text().includes('Resuelto por Dirección Escolar Demo el '));
    assert.ok(view.text().includes('Elena Arias Demo · Apoderado'));
    assert.ok(view.text().includes('Se conversó con las partes y se aclaró el mensaje.'));
    assert.equal(view.buttons('Resolver reporte').length, 0, 'un reporte resuelto no se vuelve a resolver');
    await view.click('Todos');
    assert.equal(view.rows().length, 2);
    await view.click('Abiertos');
    assert.equal(view.rows().length, 1);
    const params = reads(view, 'reports').map(c => c.params);
    assert.deepEqual(params, [{ page: 0, size: 20, status: 'OPEN' }, { page: 0, size: 20, status: 'RESOLVED' }, { page: 0, size: 20 }, { page: 0, size: 20, status: 'OPEN' }]);
    noTechnical(view.text());
  });
});

test('resolver reporte: sin motivo no hay petición; con motivo queda Resuelto y la alerta vinculada también', async () => {
  await mount({}, async view => {
    await view.click('Resolver reporte');
    const dialog = view.dialog()!;
    assert.ok(dialog);
    assert.ok(text(dialog).includes('/500 caracteres'));
    await view.submit(dialog);
    assert.ok(text(view.dialog()!).includes('Indica el motivo.'));
    assert.equal(view.posts().length, 0);
    await view.type('  Se habló con la familia.  ', dialog);
    await view.submit(view.dialog()!);
    assert.equal(view.posts().length, 1);
    assert.match(view.posts()[0].url ?? '', /^\/v1\/management\/messaging\/reports\/\d+\/resolve$/);
    assert.deepEqual(JSON.parse(String(view.posts()[0].data)), { reason: 'Se habló con la familia.' });
    assert.equal(view.dialog(), undefined);
    assert.equal(view.rows().length, 0, 'sale de «Abiertos»');
    assert.equal(view.store.messaging.alerts.filter(a => a.type === 'MESSAGE_REPORTED' && a.status === 'OPEN' && a.reportId !== null).length, 0, 'la alerta vinculada también quedó resuelta');
    await view.click('Resueltos');
    assert.equal(view.rows().length, 2);
    assert.ok(view.text().includes('Motivo: Se habló con la familia.'));
    // La pestaña Alertas recarga con el estado vigente.
    await view.click('Alertas');
    await view.click('Resueltos');
    assert.ok(view.text().includes('Se habló con la familia.'));
  });
});

test('resolver un reporte ya resuelto (409) muestra el mensaje por código y no el del backend', async () => {
  await mount({ wrap: inner => config => (/resolve$/.test(config.url ?? '') ? Promise.reject(httpError(config, 409, { error: 'Conflict', message: 'PRIVATE DETAIL', code: 'REPORT_ALREADY_RESOLVED' })) : inner(config)) }, async view => {
    await view.click('Resolver reporte');
    await view.type('Motivo', view.dialog()!);
    const reportReads = reads(view, 'reports').length;
    await view.submit(view.dialog()!);
    const dialog = view.dialog()!;
    assert.ok(dialog, 'el diálogo sigue abierto');
    assert.ok(text(dialog).includes('El reporte ya fue resuelto. La lista se está actualizando.'));
    assert.equal(reads(view, 'reports').length, reportReads + 1, 'la lista se recargó');
    noTechnical(text(dialog));
    await view.click('Cancelar', 0, dialog);
    assert.equal(view.dialog(), undefined);
  });
});

test('alertas: columnas con usuario y alumno, «Resolver alerta» en todas las abiertas salvo la huérfana, que muestra un aviso', async () => {
  await mount({}, async view => {
    await view.click('Alertas');
    assert.equal(view.rows().length, 4);
    const t = view.text();
    const headers = view.renderer.root.findAllByType('th');
    assert.deepEqual(headers.map(th => text(th)), ['Fecha y hora', 'Tipo', 'Usuario', 'Alumno', 'Detalle', 'Estado', 'Acciones']);
    assert.match(headers[6].props.className, /text-right/, 'Acciones alineado con sus botones');
    for (const expected of ['Término bloqueado', 'Mensaje reportado', 'El mensaje no corresponde a la actividad.', 'Intento de envío bloqueado por término filtrado: Frase de ejemplo',
      'Carlos Huamán Demo · Docente', 'Elena Arias Demo · Apoderado', 'Rosa Quispe Demo · Docente', 'Luis Arias Demo', 'Ana Arias Demo']) {
      assert.ok(t.includes(expected), expected);
    }
    assert.equal(view.buttons('Resolver reporte').length, 0, 'ya no hay «Resolver reporte» en alertas');
    assert.equal(view.buttons('Resolver alerta').length, 3, 'la huérfana no tiene botón');
    // Sin conversación: no se supervisa y el alumno es «No aplica».
    const nullRow = view.rows().find(row => text(row).includes('Frase de ejemplo'))!;
    assert.equal(view.buttons('Leer conversación supervisada', nullRow).length, 0);
    assert.equal(view.buttons('Resolver alerta', nullRow).length, 1);
    assert.ok(text(nullRow).includes('No aplica'));
    // Huérfana sin nombres: fallback y aviso, sin botón de resolver.
    const orphan = view.rows().find(row => text(row).includes('Reporte antiguo de un mensaje ya eliminado.'))!;
    assert.ok(text(orphan).includes('No disponible'));
    assert.ok(text(orphan).includes('El mensaje reportado ya no está disponible.'));
    assert.equal(view.buttons('Resolver alerta', orphan).length, 0);
    assert.equal(view.buttons('Leer conversación supervisada', orphan).length, 1);
    noTechnical(t);
    assert.ok(!/\b(960|961|970|990)\b/.test(t), 'sin ids de usuario');
  });
});

test('resolver alerta de término bloqueado: POST a alerts/{id}/resolve, el modal lo describe y no toca los reportes', async () => {
  await mount({}, async view => {
    await view.click('Alertas');
    const reportsOpenBefore = view.store.messaging.reports.filter(r => r.status === 'OPEN').length;
    const blockedRow = view.rows().find(row => text(row).includes('Frase de ejemplo'))!;
    await view.click('Resolver alerta', 0, blockedRow);
    const dialog = view.dialog()!;
    assert.ok(text(dialog).includes('La alerta quedará cerrada con tu motivo.'));
    await view.type('Término revisado', dialog);
    await view.submit(dialog);
    assert.equal(view.posts().length, 1);
    assert.match(view.posts()[0].url ?? '', /^\/v1\/management\/messaging\/alerts\/\d+\/resolve$/);
    assert.equal(view.rows().length, 3);
    assert.equal(view.store.messaging.reports.filter(r => r.status === 'OPEN').length, reportsOpenBefore);
    await view.click('Todos');
    assert.equal(view.rows().length, 5);
  });
});

test('resolver la alerta de mensaje reportado llama a alerts/{id}/resolve (no a reports) y cierra también el reporte', async () => {
  await mount({}, async view => {
    await view.click('Alertas');
    const reportedRow = view.rows().find(row => text(row).includes('El mensaje no corresponde a la actividad.'))!;
    await view.click('Resolver alerta', 0, reportedRow);
    assert.ok(text(view.dialog()!).includes('Se cerrará la alerta y también su reporte, si sigue abierto.'));
    await view.type('Aclarado', view.dialog()!);
    await view.submit(view.dialog()!);
    assert.equal(view.posts().length, 1);
    assert.match(view.posts()[0].url ?? '', /\/alerts\/\d+\/resolve$/);
    assert.ok(!view.calls.some(call => /\/reports\/\d+\/resolve$/.test(call.url ?? '')), 'no se llama a reports/{id}/resolve');
    assert.equal(view.store.messaging.reports.filter(r => r.status === 'OPEN').length, 0, 'el reporte quedó cerrado por el backend');
    assert.equal(view.dialog(), undefined);
    assert.equal(view.rows().length, 3);
    await view.click('Resueltos');
    assert.ok(view.text().includes('Resuelto por Dirección Escolar Demo el '));
  });
});

test('resolver una alerta huérfana (409 ALERT_REPORT_NOT_AVAILABLE): mensaje claro, modal abierto y la lista se recarga', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const orphan = store.messaging.alerts.find(a => a.type === 'MESSAGE_REPORTED' && a.reportId === null)!;
  let stale = true;
  // La primera lista llega desactualizada (la huérfana aparece con vínculos): así el botón existe y el backend responde 409.
  await mount({ store, wrap: inner => async config => {
    const reply = await inner(config);
    if (stale && config.method === 'get' && /alerts$/.test(config.url ?? '')) {
      const data = reply.data as { content: Array<{ id: number; reportId: number | null; messageId: number | null }> };
      reply.data = { ...data, content: data.content.map(item => (item.id === orphan.id ? { ...item, reportId: 1, messageId: 1 } : item)) };
    }
    return reply;
  } }, async view => {
    await view.click('Alertas');
    const row = view.rows().find(r => text(r).includes('Reporte antiguo de un mensaje ya eliminado.'))!;
    await view.click('Resolver alerta', 0, row);
    await view.type('Intento', view.dialog()!);
    const alertReads = reads(view, 'alerts').length;
    stale = false;
    await view.submit(view.dialog()!);
    const dialog = view.dialog()!;
    assert.ok(dialog, 'el modal sigue abierto con el error visible');
    assert.ok(text(dialog).includes('El mensaje reportado ya no está disponible, por lo que esta alerta no se puede resolver. La lista se está actualizando.'));
    assert.ok(dialog.findAll(node => node.props.role === 'alert').length >= 1);
    assert.equal(reads(view, 'alerts').length, alertReads + 1, 'la lista se recargó');
    noTechnical(text(dialog));
    await view.click('Cancelar', 0, dialog);
    const fresh = view.rows().find(r => text(r).includes('Reporte antiguo de un mensaje ya eliminado.'))!;
    assert.equal(view.buttons('Resolver alerta', fresh).length, 0, 'tras recargar ya no ofrece el botón');
    assert.ok(text(fresh).includes('El mensaje reportado ya no está disponible.'));
    assert.equal(orphan.status, 'OPEN', 'la alerta sigue abierta');
  });
});

test('términos: lista, duplicado 409, alta, validación y borrado con confirmación', async () => {
  await mount({}, async view => {
    await view.click('Términos');
    const items = () => view.renderer.root.findAllByType('li');
    assert.equal(items().length, 2);
    assert.ok(view.text().includes(MOCK_BLOCKED_TERM));
    assert.ok(view.text().includes('Frase de ejemplo'));
    // Vacío: validación local y sin petición.
    await view.submit();
    assert.ok(view.text().includes('Escribe el término.'));
    assert.equal(view.posts().length, 0);
    // Duplicado (misma forma normalizada): 409 con su mensaje.
    await view.type('FRASE-de-ejemplo');
    await view.submit();
    assert.ok(view.text().includes('Ese término ya está en la lista.'));
    noTechnical(view.text());
    assert.equal(items().length, 2);
    // Alta nueva.
    await view.type('  Término nuevo  ');
    await view.submit();
    assert.deepEqual(JSON.parse(String(view.posts()[1].data)), { term: 'Término nuevo' });
    assert.equal(items().length, 3);
    // Eliminar con confirmación: cancelar no borra.
    await view.click('Eliminar', 2);
    assert.ok(text(view.dialog()!).includes('Término nuevo'));
    await view.click('Cancelar', 0, view.dialog());
    assert.equal(view.calls.filter(c => c.method === 'delete').length, 0);
    await view.click('Eliminar', 2);
    await view.click('Eliminar', 0, view.dialog());
    const deletes = view.calls.filter(c => c.method === 'delete');
    assert.equal(deletes.length, 1);
    assert.match(deletes[0].url ?? '', /\/terms\/\d+$/);
    assert.equal(items().length, 2);
    assert.equal(view.dialog(), undefined);
  });
});

test('supervisión: sin motivo no hay petición; con motivo se registra, muestra participantes y resalta el mensaje reportado', async () => {
  await mount({}, async view => {
    await view.click('Leer conversación supervisada');
    const dialog = view.dialog()!;
    assert.ok(text(dialog).includes('Esta lectura queda registrada en la auditoría con tu motivo. Cada página que consultes también se registra.'));
    assert.equal(view.posts().length, 0, 'abrir el modal no pide nada');
    await view.submit(dialog);
    assert.ok(text(view.dialog()!).includes('Indica el motivo.'));
    assert.equal(view.posts().length, 0);
    await view.type('  Revisión del reporte  ', dialog);
    await view.submit(view.dialog()!);
    assert.equal(view.posts().length, 1);
    assert.equal(view.posts()[0].url, '/v1/management/messaging/conversations/3/supervise');
    assert.deepEqual(view.posts()[0].params, { page: 0, size: 50 });
    assert.deepEqual(JSON.parse(String(view.posts()[0].data)), { reason: 'Revisión del reporte' });
    assert.deepEqual(view.store.messaging.supervisions, [{ conversationId: 3, reason: 'Revisión del reporte', page: 0, size: 50 }]);
    const t = text(view.dialog()!);
    for (const expected of ['Experimento del laboratorio', 'Participantes: Carlos Huamán Demo (Docente) · Elena Arias Demo (Apoderado) · Luis Arias Demo (Alumno)',
      'Recuerden traer el material del experimento el jueves.', 'Entendido, profesor. Luis lo llevará.', 'Mensaje reportado', 'Solo lectura']) assert.ok(t.includes(expected), expected);
    assert.equal(view.dialog()!.findAll(node => node.type === 'textarea' || node.type === 'input').length, 0, 'sin caja de envío');
    assert.equal(view.buttons('Cargar anteriores').length, 0, 'una sola página');
    // Solo el mensaje reportado (el de Elena) lleva la marca.
    const marked = view.dialog()!.findAllByType('li').filter(li => text(li).includes('Mensaje reportado'));
    assert.equal(marked.length, 1);
    assert.ok(text(marked[0]).includes('Entendido, profesor. Luis lo llevará.'));
    noTechnical(t);
    await view.click('Cerrar', 0, view.dialog());
    assert.equal(view.dialog(), undefined);
    // El motivo no sobrevive al cierre: al abrir de nuevo se vuelve a pedir y no hay lectura previa.
    await view.click('Leer conversación supervisada');
    assert.equal(view.posts().length, 1);
    assert.ok(text(view.dialog()!).includes('Esta lectura queda registrada'));
    assert.equal(view.dialog()!.findAllByType('textarea')[0].props.value, '');
  });
});

function crowd(store: MockStore, count: number): void {
  const base = store.messaging.messages.find(m => m.conversationId === 3)!;
  for (let i = 0; i < count; i += 1) {
    store.messaging.messages.push({ ...base, id: 9000 + i, content: `Mensaje de relleno ${i}`, sentAt: new Date(Date.parse('2030-01-01T00:00:00Z') + i * 60_000).toISOString() });
  }
}

test('Cargar anteriores reenvía el mismo motivo, avisa que cada página se audita y encuentra el mensaje reportado', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  crowd(store, 60);
  await mount({ store }, async view => {
    await view.click('Leer conversación supervisada');
    await view.type('Motivo en memoria', view.dialog()!);
    await view.submit(view.dialog()!);
    const dialog = () => view.dialog()!;
    assert.ok(text(dialog()).includes('El mensaje reportado no está entre los mensajes cargados. Carga mensajes anteriores para encontrarlo.'));
    assert.equal(dialog().findAllByType('li').filter(li => text(li).includes('Mensaje reportado')).length, 0);
    assert.ok(text(dialog()).includes('Cada página que cargues queda registrada en la auditoría con tu motivo.'));
    await view.click('Cargar anteriores', 0, dialog());
    assert.equal(view.posts().length, 2);
    assert.deepEqual(view.posts()[1].params, { page: 1, size: 50 });
    assert.deepEqual(JSON.parse(String(view.posts()[1].data)), { reason: 'Motivo en memoria' });
    assert.deepEqual(view.store.messaging.supervisions.map(s => [s.page, s.reason]), [[0, 'Motivo en memoria'], [1, 'Motivo en memoria']]);
    assert.ok(!text(dialog()).includes('no está entre los mensajes cargados'));
    assert.equal(dialog().findAllByType('li').filter(li => text(li).includes('Mensaje reportado')).length, 1);
    assert.equal(view.buttons('Cargar anteriores', dialog()).length, 0, 'ya no hay más páginas');
    // Orden ascendente: el mensaje más antiguo va primero.
    assert.ok(text(dialog().findAllByType('li')[0]).includes('Recuerden traer el material'));
  });
});

test('una lectura supervisada no genera sondeo: pasa el tiempo y no hay más peticiones', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    await mount({}, async view => {
      await view.click('Leer conversación supervisada');
      await view.type('Motivo', view.dialog()!);
      await view.submit(view.dialog()!);
      const before = view.calls.length;
      await act(async () => { mock.timers.tick(10 * 60_000); });
      await view.settle();
      assert.equal(view.calls.length, before);
      assert.equal(view.store.messaging.supervisions.length, 1);
    });
  } finally {
    mock.timers.reset();
  }
});

test('supervisión: error por código (404) deja solo el mensaje y «Cerrar», sin formulario ni envío', async () => {
  await mount({ wrap: inner => config => (/supervise$/.test(config.url ?? '') ? Promise.reject(httpError(config, 404, { error: 'Not Found', message: 'PRIVATE DETAIL', code: 'CONVERSATION_NOT_FOUND' })) : inner(config)) }, async view => {
    await view.click('Leer conversación supervisada');
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    const t = text(view.dialog()!);
    assert.ok(t.includes('La conversación ya no está disponible.'));
    noTechnical(t);
    assert.equal(view.dialog()!.findAllByType('textarea').length, 0);
    assert.equal(view.dialog()!.findAllByType('form').length, 0, 'sin botón de envío');
    await view.click('Cerrar', 0, view.dialog());
    assert.equal(view.dialog(), undefined);
  });
});

test('supervisión: 403 oculta el envío y deja el aviso de permiso y «Cerrar»', async () => {
  await mount({ wrap: inner => config => (/supervise$/.test(config.url ?? '') ? Promise.reject(httpError(config, 403)) : inner(config)) }, async view => {
    await view.click('Leer conversación supervisada');
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    assert.ok(text(view.dialog()!).includes(FORBIDDEN_ACTION_MESSAGE));
    assert.equal(view.dialog()!.findAllByType('form').length, 0);
    assert.equal(view.buttons('Cerrar', view.dialog()).length, 1);
  });
});

test('supervisión: mientras la lectura está en curso no se cierra (X, Cancelar y Escape) y el aviso lo explica', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await mount({ wrap: inner => async config => { if (/supervise$/.test(config.url ?? '')) await gate; return inner(config); } }, async view => {
    await view.click('Leer conversación supervisada');
    assert.ok(text(view.dialog()!).includes('La lectura se registra al enviarla, aunque cierres la ventana.'));
    await view.type('Motivo', view.dialog()!);
    await act(async () => { void view.dialog()!.findByType('form').props.onSubmit({ preventDefault() {} }); });
    await view.settle();
    const dialog = view.dialog()!;
    const closeX = dialog.findAllByType('button').find(node => node.props['aria-label'] === 'Cerrar')!;
    assert.equal(closeX.props.disabled, true);
    assert.equal(view.buttons('Cancelar', dialog)[0].props.disabled, true);
    await act(async () => { dialog.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
    assert.ok(view.dialog(), 'Escape no cierra durante la lectura');
    release();
    await view.settle();
    assert.ok(text(view.dialog()!).includes('Solo lectura'));
    await act(async () => { view.dialog()!.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
    assert.equal(view.dialog(), undefined, 'Escape cierra con el hilo ya cargado');
  });
});

test('supervisión: el foco pasa al título al aparecer el hilo y «Cargar anteriores» deshabilitado no lo suelta', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  crowd(store, 60);
  const focusLog: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  await mount({ store, focusLog, wrap: inner => async config => { if (/supervise$/.test(config.url ?? '') && (calls += 1) === 2) await gate; return inner(config); } }, async view => {
    await view.click('Leer conversación supervisada');
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    assert.ok(focusLog.includes('h3'), 'el título recibe el foco al aparecer el hilo');
    const dialog = () => view.dialog()!;
    assert.equal(dialog().findAllByType('h3')[0].props.tabIndex, -1);
    await view.click('Cargar anteriores', 0, dialog());
    const more = view.buttons('Cargando...', dialog())[0];
    assert.equal(more.props.disabled, undefined, 'no usa disabled: el foco no se pierde');
    assert.equal(more.props['aria-disabled'], true);
    const titleFocuses = focusLog.filter(type => type === 'h3').length;
    release();
    await view.settle();
    assert.equal(view.buttons('Cargar anteriores', dialog()).length, 0);
    assert.equal(focusLog.filter(type => type === 'h3').length, titleFocuses + 1, 'al desaparecer «Cargar anteriores» el foco pasa al título');
  });
});

test('alerta MESSAGE_REPORTED huérfana y resuelta no rompe la página; la abierta huérfana no ofrece resolver y avisa', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const base = store.messaging.alerts.find(a => a.type === 'MESSAGE_REPORTED' && a.status === 'RESOLVED')!;
  store.messaging.alerts.push({ ...base, id: store.messaging.nextId(), conversationId: null, messageId: null, reportId: null, detail: 'Alerta huérfana resuelta' });
  store.messaging.alerts.push({ ...base, id: store.messaging.nextId(), conversationId: null, messageId: null, reportId: null, status: 'OPEN', detail: 'Alerta huérfana abierta',
    resolvedByUserId: null, resolutionReason: null, resolvedAt: null, resolvedByName: null });
  await mount({ store }, async view => {
    await view.click('Alertas');
    assert.ok(!view.text().includes('No se pudieron cargar las alertas'));
    const open = view.rows().find(row => text(row).includes('Alerta huérfana abierta'))!;
    assert.equal(view.buttons('Resolver alerta', open).length, 0);
    assert.equal(view.buttons('Resolver reporte', open).length, 0);
    assert.ok(text(open).includes('El mensaje reportado ya no está disponible.'));
    assert.equal(view.buttons('Leer conversación supervisada', open).length, 0);
    await view.click('Resueltos');
    assert.ok(!view.text().includes('No se pudieron cargar las alertas'));
    const resolved = view.rows().find(row => text(row).includes('Alerta huérfana resuelta'))!;
    assert.ok(resolved);
    assert.equal(view.buttons('Leer conversación supervisada', resolved).length, 0);
    assert.equal(view.buttons('Resolver alerta', resolved).length, 0);
    assert.ok(!text(resolved).includes('ya no está disponible'), 'el aviso solo aplica a las abiertas');
  });
});

test('términos: sin letra ni número se rechaza en pantalla y no hay petición', async () => {
  await mount({}, async view => {
    await view.click('Términos');
    const before = view.posts().length;
    await view.type('---', view.renderer.root);
    await view.submit(view.renderer.root.findAllByType('form')[0]);
    assert.ok(view.text().includes('El término debe tener al menos una letra o número.'));
    assert.equal(view.posts().length, before);
  });
});

test('al resolver la última fila de una página posterior se retrocede a la última página existente', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const open = store.messaging.reports.find(r => r.status === 'OPEN')!;
  for (let i = 0; i < 20; i += 1) store.messaging.reports.push({ ...open, id: store.messaging.nextId() });
  await mount({ store }, async view => {
    assert.equal(view.rows().length, 20);
    const next = view.renderer.root.findAllByType('button').find(node => text(node).trim() === 'Siguiente')!;
    await act(async () => { next.props.onClick(); });
    await view.settle();
    assert.equal(view.rows().length, 1);
    await view.click('Resolver reporte');
    await view.submit(view.dialog()!); // sin motivo: solo error
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    assert.equal(view.rows().length, 20, 'vuelve a la página 1 con filas, no a una vacía');
    assert.ok(!view.text().includes('No hay'));
  });
});

test('pestañas: tabIndex móvil, flechas, Inicio y Fin y relación tab-tabpanel', async () => {
  await mount({}, async view => {
    const tabs = () => view.byRole('tab');
    const key = async (name: string) => { await act(async () => { view.byRole('tablist')[0].props.onKeyDown({ key: name, preventDefault() {} }); }); await view.settle(); };
    const state = () => tabs().map(tab => [text(tab), tab.props.tabIndex, tab.props['aria-selected']]);
    assert.deepEqual(state(), [['Reportes', 0, true], ['Alertas', -1, false], ['Términos', -1, false]]);
    await key('ArrowRight');
    assert.deepEqual(state(), [['Reportes', -1, false], ['Alertas', 0, true], ['Términos', -1, false]]);
    await key('End');
    assert.equal(text(tabs().find(tab => tab.props['aria-selected'])!), 'Términos');
    await key('ArrowRight');
    assert.equal(text(tabs().find(tab => tab.props['aria-selected'])!), 'Reportes', 'da la vuelta');
    await key('ArrowLeft');
    assert.equal(text(tabs().find(tab => tab.props['aria-selected'])!), 'Términos');
    await key('Home');
    assert.equal(text(tabs().find(tab => tab.props['aria-selected'])!), 'Reportes');
    const panel = view.byRole('tabpanel')[0];
    const selected = tabs().find(tab => tab.props['aria-selected'])!;
    assert.equal(selected.props['aria-controls'], panel.props.id);
    assert.equal(panel.props['aria-labelledby'], selected.props.id);
  });
});

test('la lista de mensajes supervisados lleva su aria-label en la lista y no en un div sin rol', async () => {
  await mount({}, async view => {
    await view.click('Leer conversación supervisada');
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    const labelled = view.dialog()!.findAll(node => node.props['aria-label'] === 'Mensajes de la conversación');
    assert.deepEqual(labelled.map(node => node.type), ['ol']);
  });
});

test('alerta de término bloqueado con conversación permite supervisar sin resaltar ningún mensaje', async () => {
  await mount({}, async view => {
    await view.click('Alertas');
    const row = view.rows().find(r => text(r).includes(MOCK_BLOCKED_TERM))!;
    await view.click('Leer conversación supervisada', 0, row);
    await view.type('Motivo', view.dialog()!);
    await view.submit(view.dialog()!);
    assert.equal(view.posts()[0].url, '/v1/management/messaging/conversations/1/supervise');
    assert.equal(view.dialog()!.findAllByType('li').filter(li => text(li).includes('Mensaje reportado')).length, 0);
    assert.ok(!text(view.dialog()!).includes('no está entre los mensajes cargados'));
  });
});

test('los bloqueos del filtro y los reportes de mensajería (#187) alimentan las bandejas del mock', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const alertsBefore = store.messaging.alerts.length;
  await mount({ store }, async view => {
    // Un envío bloqueado y un reporte hechos por la mensajería de usuarios crean alertas visibles aquí.
    const docente = createMockToken('docente@demo.local', 'DOCENTE');
    const adapter = createMockAdapter({ latencyMs: 0, store });
    const asDocente = (config: InternalAxiosRequestConfig) => adapter({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${docente}`) });
    store.messaging.now = () => new Date('2026-11-02T15:00:00Z');
    await assert.rejects(asDocente({ method: 'post', url: '/v1/me/conversations/1/messages', data: JSON.stringify({ content: `hola ${MOCK_BLOCKED_TERM}` }), headers: new AxiosHeaders() } as InternalAxiosRequestConfig), /422/);
    assert.equal(store.messaging.alerts.length, alertsBefore + 1);
    const created = store.messaging.alerts[store.messaging.alerts.length - 1];
    assert.equal(created.type, 'BLOCKED_TERM');
    assert.equal(created.conversationId, 1);
    assert.equal(created.messageId, null);
    assert.equal(created.detail, `Intento de envío bloqueado por término filtrado: ${MOCK_BLOCKED_TERM}`);
    await view.click('Alertas');
    assert.equal(view.rows().length, 5);
    assert.ok(view.text().includes('Rosa Quispe Demo · Docente'), 'la alerta nueva trae el nombre del usuario');
  });
});
