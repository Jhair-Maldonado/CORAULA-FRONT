import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaBandejaIncidencias from '../feature/admin/vistas/(administrativo)/incidencias/vistaBandejaIncidencias';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore, type MockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import {
  EMPTY_INCIDENT_FILTERS, NO_ACTIONS, NO_CODE, SECTION_UNAVAILABLE, incidentFilterError, toIncidentDetailView, toIncidentQuery, toIncidentRow,
} from '../src/adapters/managementIncidentsAdapter';
import { toSectionLabels } from '../src/adapters/teacherAssignmentAdapter';
import {
  ManagementIncidentValidationError, managementIncidentErrorMessage, managementIncidentsService,
} from '../src/services/management/managementIncidentsService';
import type { IncidenciaResponse } from '../src/types/incidenciasApi';
import type { SectionResponse } from '../src/types/sectionApi';

// FRONT #209: bandeja de incidencias de la Dirección. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

const incident = (over: Partial<IncidenciaResponse> = {}): IncidenciaResponse => ({
  id: 7, sectionCourseId: 301, sectionId: 10, enrollmentId: 501, studentId: 57, studentName: 'Ana Arias Demo', studentCode: 'C26000057',
  teacherId: 201, teacherName: 'Rosa Quispe Demo', occurredAt: '2026-10-06T15:05:00Z', location: 'Aula 5A', severity: 'MODERADA',
  description: 'Discusión durante la clase.', actionsTaken: 'Se conversó con ambos.', createdAt: '2026-10-06T16:00:00Z', ...over,
});

const sections: SectionResponse[] = [
  { id: 10, academicPeriodId: 1, level: 'PRIMARY', grade: 5, name: 'A', maxCapacity: 30, enrollmentOpen: true, active: true },
];
const labels = toSectionLabels(sections);

// ---------- Adapter ----------

test('adapter: fila completa con fecha es-PE de Lima, sección etiquetada y sin enums ni ISO', () => {
  const row = toIncidentRow(incident(), labels);
  assert.equal(row.dateLabel, '06/10/2026 10:05');
  assert.equal(row.studentName, 'Ana Arias Demo');
  assert.equal(row.studentCode, 'C26000057');
  assert.equal(row.sectionLabel, '5° grado · Primaria · Sección A');
  assert.equal(row.teacherName, 'Rosa Quispe Demo');
  assert.equal(row.location, 'Aula 5A');
  assert.equal(row.severityLabel, 'Moderada');
  assert.ok(row.badgeClassName.includes('warning-ink'));
  const dump = JSON.stringify(row);
  for (const forbidden of ['MODERADA', '2026-10-06T', 'Z"']) assert.ok(!dump.includes(forbidden), forbidden);
});

test('adapter: código nulo, sección desconocida y acciones nulas', () => {
  const row = toIncidentRow(incident({ studentCode: null, sectionId: 99 }), labels);
  assert.equal(row.studentCode, NO_CODE);
  assert.equal(row.sectionLabel, SECTION_UNAVAILABLE);
  const detail = toIncidentDetailView(incident({ actionsTaken: null }), labels);
  assert.equal(detail.actionsTaken, NO_ACTIONS);
  assert.equal(detail.description, 'Discusión durante la clase.');
  assert.equal(detail.createdLabel, '06/10/2026 11:00');
  assert.equal(toIncidentDetailView(incident(), labels).actionsTaken, 'Se conversó con ambos.');
  assert.equal(toIncidentDetailView(incident(), new Map()).sectionLabel, SECTION_UNAVAILABLE);
});

test('adapter: error de filtros y consulta que omite vacíos y usa from/to', () => {
  assert.equal(incidentFilterError({ ...EMPTY_INCIDENT_FILTERS, from: '2026-10-05', to: '2026-10-01' }), 'La fecha "Hasta" no puede ser anterior a "Desde".');
  assert.equal(incidentFilterError({ ...EMPTY_INCIDENT_FILTERS, from: '2026-10-05', to: '2026-10-05' }), null);
  assert.equal(incidentFilterError({ ...EMPTY_INCIDENT_FILTERS, from: '2026-10-05' }), null);
  assert.deepEqual(toIncidentQuery(EMPTY_INCIDENT_FILTERS, 0, 20), { page: 0, size: 20 });
  assert.deepEqual(toIncidentQuery({ sectionId: '12', severity: 'GRAVE', from: '2026-10-01', to: '2026-10-31' }, 2, 20),
    { page: 2, size: 20, sectionId: 12, severity: 'GRAVE', from: '2026-10-01', to: '2026-10-31' });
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
const emptyPage = (config: InternalAxiosRequestConfig) => reply(config, { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });

test('service: list envía solo la lista blanca, con from/to', async () => {
  await withAdapter(emptyPage, async calls => {
    await managementIncidentsService.list({ sectionId: 12, severity: 'GRAVE', from: '2026-10-01', to: '2026-10-31', dateFrom: 'x', evil: 'y' } as never);
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/management/incidents');
    assert.deepEqual(calls[0].params, { page: 0, size: 20, sectionId: 12, severity: 'GRAVE', from: '2026-10-01', to: '2026-10-31' });
  });
});

test('service: rechaza sin red ids no positivos, rango invertido, gravedad, fechas y paginación inválidas', async () => {
  await withAdapter(emptyPage, async calls => {
    const bad: unknown[] = [{ sectionId: 0 }, { studentId: -1 }, { severity: 'RARA' }, { from: '2026-02-31' }, { from: '2026-10-05', to: '2026-10-01' }, { page: -1 }, { size: 101 }, { size: 0 }];
    for (const query of bad) await assert.rejects(managementIncidentsService.list(query as never), ManagementIncidentValidationError);
    await assert.rejects(managementIncidentsService.detail(0), ManagementIncidentValidationError);
    await assert.rejects(managementIncidentsService.detail(1.5), ManagementIncidentValidationError);
    assert.deepEqual(calls, []);
  });
});

test('service: rechaza respuestas incoherentes con el filtro o con el contrato', async () => {
  const page = (content: unknown[], over: object = {}) => (config: InternalAxiosRequestConfig) =>
    reply(config, { content, page: 0, size: 20, totalElements: content.length, totalPages: 1, ...over });
  await withAdapter(page([incident({ severity: 'LEVE' })]), async () => {
    await assert.rejects(managementIncidentsService.list({ severity: 'GRAVE' }), /no pudo verificarse/);
  });
  await withAdapter(page([incident({ sectionId: 11 })]), async () => {
    await assert.rejects(managementIncidentsService.list({ sectionId: 10 }), /no pudo verificarse/);
  });
  await withAdapter(page([incident(), incident()]), async () => {
    await assert.rejects(managementIncidentsService.list({}), /no pudo verificarse/);
  });
  await withAdapter(page([], { page: 3 }), async () => {
    await assert.rejects(managementIncidentsService.list({}), /no pudo verificarse/);
  });
  await withAdapter(config => reply(config, { ...incident(), id: 8 }), async () => {
    await assert.rejects(managementIncidentsService.detail(7), /no pudo verificarse/);
  });
  await withAdapter(page([incident()]), async () => {
    assert.equal((await managementIncidentsService.list({ severity: 'MODERADA', sectionId: 10 })).content[0].id, 7);
  });
});

test('service: mensajes por estado y nunca el message del backend', () => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const list = (status: number) => managementIncidentErrorMessage(httpError(config, status));
  const detail = (status: number) => managementIncidentErrorMessage(httpError(config, status), 'detail');
  assert.equal(list(400), 'Revisa los filtros: sección, gravedad y rango de fechas.');
  assert.equal(detail(400), 'La incidencia solicitada no es válida.');
  assert.equal(list(401), 'Tu sesión expiró. Vuelve a iniciar sesión.');
  assert.equal(list(403), 'No tienes permiso para consultar las incidencias.');
  assert.equal(detail(404), 'La incidencia ya no está disponible.');
  assert.equal(list(500), 'No se pudieron cargar las incidencias. Intenta nuevamente.');
  assert.equal(detail(500), 'No se pudo cargar la incidencia. Intenta nuevamente.');
  assert.equal(managementIncidentErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK', config)), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  assert.equal(managementIncidentErrorMessage(new Error('contrato')), 'No se pudieron cargar las incidencias. Intenta nuevamente.');
  assert.equal(managementIncidentErrorMessage(new ManagementIncidentValidationError('Local.')), 'Local.');
  for (const status of [400, 403, 404, 500]) assert.ok(!list(status).includes('PRIVATE') && !detail(status).includes('PRIVATE'));
});

// ---------- Mock del backend ----------

function mockBackend(store: MockStore = withUsagePolicyAccepted(createMockStore())) {
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken('admin@demo.local', 'ADMINISTRADOR');
  return (config: InternalAxiosRequestConfig) => mock({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
}

test('mock: lista ordenada, filtros por sección, gravedad y rango, y validaciones', async () => {
  await withAdapter(mockBackend(), async () => {
    const all = await managementIncidentsService.list({});
    assert.equal(all.totalElements, 5);
    const stamps = all.content.map(i => i.occurredAt);
    assert.deepEqual(stamps, [...stamps].sort().reverse(), 'occurredAt DESC');
    assert.deepEqual(new Set((await managementIncidentsService.list({ sectionId: 12 })).content.map(i => i.sectionId)), new Set([12]));
    assert.equal((await managementIncidentsService.list({ sectionId: 11 })).content.length, 0);
    const grave = (await managementIncidentsService.list({ severity: 'GRAVE' })).content;
    assert.equal(grave.length, 1);
    assert.equal(grave[0].severity, 'GRAVE');
    assert.equal((await managementIncidentsService.list({ sectionId: 12, severity: 'GRAVE' })).content.length, 1);
    assert.equal((await managementIncidentsService.list({ sectionId: 10, severity: 'GRAVE' })).content.length, 0);
    const oldest = all.content[all.content.length - 1];
    const day = new Date(new Date(oldest.occurredAt).getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
    assert.ok((await managementIncidentsService.list({ from: day, to: day })).content.some(i => i.id === oldest.id), 'rango inclusivo');
    assert.equal((await managementIncidentsService.list({ page: 1, size: 2 })).content.length, 2);
    for (const params of [{ from: '2026-10-05', to: '2026-10-01' }, { severity: 'RARA' }, { sectionId: '0' }, { size: '101' }, { from: 'ayer' }]) {
      await assert.rejects(httpClient.get('/v1/management/incidents', { params }), /400/);
    }
    await assert.rejects(httpClient.get('/v1/management/incidents/0'), /400/);
    await assert.rejects(httpClient.get('/v1/management/incidents/99999'), (error: unknown) =>
      (error as AxiosError<{ code: string }>).response?.data.code === 'INCIDENT_NOT_FOUND');
    const first = all.content[0];
    assert.equal((await managementIncidentsService.detail(first.id)).id, first.id);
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

const rowsOf = (view: View) => view.renderer.root.findAllByType('tbody').flatMap(body => body.findAllByType('tr'));
const field = (view: View, label: string) => view.renderer.root.findAllByType('select').find(node => node.parent && text(node.parent).startsWith(label))!;
async function choose(view: View, label: string, value: string) {
  await act(async () => { field(view, label).props.onChange({ target: { value } }); });
}
async function applyFilters(view: View) {
  await act(async () => { view.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  await view.settle();
}
const incidentCalls = (view: View) => view.calls.filter(c => c.url === '/v1/management/incidents');

test('la bandeja muestra las incidencias de la fixture sin datos técnicos', async () => {
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', mockBackend(), async view => {
    const t = view.text();
    for (const expected of ['Incidencias', 'Fecha y hora', 'Estudiante', 'Sección', 'Docente', 'Gravedad', 'Lugar', 'Ana Arias Demo', 'C26000057',
      '5° grado · Primaria · Sección A', '1° grado · Secundaria · Sección A', 'Leve', 'Moderada', 'Grave', 'Total: 5']) assert.ok(t.includes(expected), expected);
    for (const forbidden of ['LEVE', 'MODERADA', 'GRAVE', 'INCIDENT_']) assert.ok(!t.includes(forbidden), forbidden);
    assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(t), 'sin fechas ISO');
    assert.equal(rowsOf(view).length, 5);
    assert.equal(view.byRole('dialog').length, 0);
  });
});

test('filtros: sección y gravedad cambian las filas, 11 queda vacío y Limpiar restaura', async () => {
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', mockBackend(), async view => {
    const options = field(view, 'Sección').findAllByType('option').map(text);
    assert.deepEqual(options, ['Todas', '5° grado · Primaria · Sección A', '5° grado · Primaria · Sección B', '1° grado · Secundaria · Sección A']);
    await choose(view, 'Sección', '12');
    await choose(view, 'Gravedad', 'GRAVE');
    await applyFilters(view);
    assert.equal(rowsOf(view).length, 1);
    assert.ok(view.text().includes('Luis Arias Demo'));
    assert.deepEqual(incidentCalls(view).at(-1)?.params, { page: 0, size: 20, sectionId: 12, severity: 'GRAVE' });
    await choose(view, 'Sección', '11');
    await choose(view, 'Gravedad', '');
    await applyFilters(view);
    assert.equal(rowsOf(view).length, 0);
    assert.ok(view.text().includes('No hay incidencias que coincidan con los filtros.'));
    await view.click('Limpiar');
    assert.equal(rowsOf(view).length, 5);
  });
});

test('filtros: rango invertido muestra el error accesible y no consulta', async () => {
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', mockBackend(), async view => {
    const before = incidentCalls(view).length;
    await act(async () => { view.renderer.root.findAllByType('input').find(i => i.props.type === 'date' && text(i.parent!).startsWith('Desde'))!.props.onChange({ target: { value: '2026-10-05' } }); });
    await act(async () => { view.renderer.root.findAllByType('input').find(i => i.props.type === 'date' && text(i.parent!).startsWith('Hasta'))!.props.onChange({ target: { value: '2026-10-01' } }); });
    await applyFilters(view);
    assert.ok(view.text().includes('La fecha "Hasta" no puede ser anterior a "Desde".'));
    const hasta = view.renderer.root.findAllByType('input').find(i => text(i.parent!).startsWith('Hasta'))!;
    assert.equal(hasta.props['aria-invalid'], true);
    assert.equal(hasta.props['aria-describedby'], 'incidencias-filtro-error');
    assert.equal(incidentCalls(view).length, before);
  });
});

test('sin incidencias ni filtros muestra el vacío general', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  store.incidents = [];
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', mockBackend(store), async view => {
    assert.ok(view.text().includes('No hay incidencias registradas.'));
  });
});

test('error 500 con Reintentar recupera la lista y nunca muestra el message del backend', async () => {
  let failing = true;
  const backend = mockBackend();
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', config => (failing && config.url === '/v1/management/incidents' ? Promise.reject(httpError(config, 500)) : backend(config)), async view => {
    assert.ok(view.text().includes('No se pudieron cargar las incidencias. Intenta nuevamente.'));
    assert.ok(!view.text().includes('PRIVATE'));
    failing = false;
    await view.click('Reintentar');
    assert.equal(rowsOf(view).length, 5);
  });
});

test('403 del backend muestra el estado sin acceso y sin Reintentar', async () => {
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', config => Promise.reject(httpError(config, 403)), async view => {
    assert.ok(view.text().includes('No tienes permiso para consultar las incidencias.'));
    assert.equal(view.button('Reintentar'), undefined);
  });
});

test('si las secciones fallan, el filtro se deshabilita con aviso y la lista sigue funcionando', async () => {
  const backend = mockBackend();
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', config => (config.url === '/v1/management/sections' ? Promise.reject(httpError(config, 500)) : backend(config)), async view => {
    assert.equal(field(view, 'Sección').props.disabled, true);
    assert.ok(view.text().includes('No se pudieron cargar las secciones'));
    assert.equal(rowsOf(view).length, 5);
    assert.ok(view.text().includes(SECTION_UNAVAILABLE));
  });
});

test('Ver detalle abre el diálogo con descripción y acciones; Escape lo cierra', async () => {
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', mockBackend(), async view => {
    const open = view.renderer.root.findAllByType('button').find(b => String(b.props['aria-label'] ?? '').startsWith('Ver detalle'))!;
    await act(async () => { open.props.onClick(); });
    await view.settle();
    const dialog = view.byRole('dialog')[0];
    assert.ok(dialog);
    assert.equal(dialog.props['aria-modal'], 'true');
    const t = text(dialog);
    for (const expected of ['Detalle de la incidencia', 'Descripción', 'Acciones tomadas', 'Registrada el']) assert.ok(t.includes(expected), expected);
        await act(async () => { dialog.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
    assert.equal(view.byRole('dialog').length, 0);
  });
});

test('detalle con 404 muestra «ya no está disponible» sin Reintentar', async () => {
  const backend = mockBackend();
  await mount(<VistaBandejaIncidencias />, 'ADMINISTRADOR', config => (/incidents\/\d+$/.test(config.url ?? '') ? Promise.reject(httpError(config, 404)) : backend(config)), async view => {
    const open = view.renderer.root.findAllByType('button').find(b => String(b.props['aria-label'] ?? '').startsWith('Ver detalle'))!;
    await act(async () => { open.props.onClick(); });
    await view.settle();
    assert.ok(text(view.byRole('dialog')[0]).includes('La incidencia ya no está disponible.'));
    assert.equal(view.byRole('dialog')[0].findAllByType('button').filter(b => text(b) === 'Reintentar').length, 0);
  });
});

test('DIRECTIVO ve el aviso de sin acceso y no se llama a httpClient', async () => {
  await mount(<VistaBandejaIncidencias />, 'DIRECTIVO', mockBackend(), async view => {
    assert.ok(view.text().includes('No tienes acceso a la bandeja de incidencias'));
    assert.deepEqual(view.calls, []);
    assert.equal(view.renderer.root.findAllByType('table').length, 0);
  });
});

test('DOCENTE, APODERADO y ESTUDIANTE tampoco consultan', async () => {
  for (const role of ['DOCENTE', 'APODERADO', 'ESTUDIANTE'] as const) {
    await mount(<VistaBandejaIncidencias />, role, mockBackend(), async view => {
      assert.ok(view.text().includes('No tienes acceso a la bandeja de incidencias'), role);
      assert.deepEqual(view.calls, [], role);
    });
  }
});
