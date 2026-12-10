import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaDispositivosAsistencia from '../feature/admin/vistas/(sistema)/dispositivos/vistaDispositivosAsistencia';
import { AdminSidebar } from '../layout/admin/adminSidebar';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore, mockDeviceToken, type MockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { activeDevicesInSection, toAttendanceDeviceRow, toAttendanceDeviceRows, toSectionOptions, type PeriodContext } from '../src/adapters/attendanceDevicesAdapter';
import {
  attendanceDeviceErrorMessage, attendanceDevicesService, AttendanceDeviceValidationError,
} from '../src/services/admin/attendanceDevicesService';
import type { AttendanceDeviceResponse } from '../src/types/attendanceDevicesApi';
import type { SectionResponse } from '../src/types/sectionApi';
import { FORBIDDEN_ACTION_MESSAGE } from '../src/config/permissions';

// FRONT #184 (BIO-SIM-GESTION): dispositivos de asistencia de la Dirección. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FAKE_TOKEN = 'MOCK-TOKEN-NO-REAL-PRUEBA';
const sections: SectionResponse[] = [
  { id: 10, academicPeriodId: 1, level: 'PRIMARY', grade: 5, name: 'A', maxCapacity: 30, enrollmentOpen: true, active: true },
  { id: 12, academicPeriodId: 1, level: 'SECONDARY', grade: 1, name: 'A', maxCapacity: 30, enrollmentOpen: true, active: true },
];
const device = (over: Partial<AttendanceDeviceResponse> = {}): AttendanceDeviceResponse => ({
  id: 1, sectionId: 10, name: 'Lector Demo', state: 'ACTIVE', pairedBy: 1, pairedAt: '2026-10-20T15:05:00Z', revokedAt: null,
  lastHeartbeat: '2026-10-21T15:05:00Z', online: true, ...over,
});
const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');
function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

// ---------- Adapter ----------

test('adapter: dispositivo activo conectado con todos los campos', () => {
  const row = toAttendanceDeviceRows([device()], sections)[0];
  assert.equal(row.stateLabel, 'Activo');
  assert.equal(row.connectionLabel, 'Conectado');
  assert.equal(row.online, true);
  assert.equal(row.sectionLabel, '5° grado · Primaria · Sección A');
  assert.equal(row.revokedAtLabel, '—');
  assert.match(row.pairedAtLabel, /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  assert.match(row.lastHeartbeatLabel, /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  for (const value of Object.values(row)) assert.ok(typeof value !== 'string' || !/ACTIVE|REVOKED|T\d\d:\d\d|Z$/.test(value), String(value));
  assert.ok(!('pairedBy' in row), 'pairedBy se omite (R8)');
});

test('adapter: activo sin señal, revocado, latido nulo y sección desconocida', () => {
  const lost = toAttendanceDeviceRow(device({ online: false }), new Map());
  assert.equal(lost.connectionLabel, 'Sin señal');
  assert.equal(lost.sectionLabel, 'Sección no disponible');
  const revoked = toAttendanceDeviceRow(device({ state: 'REVOKED', online: true, revokedAt: '2026-10-22T10:00:00Z' }), new Map());
  assert.equal(revoked.stateLabel, 'Revocado');
  assert.equal(revoked.connectionLabel, '—');
  assert.equal(revoked.online, false);
  assert.notEqual(revoked.revokedAtLabel, '—');
  const pending = toAttendanceDeviceRow(device({ lastHeartbeat: null, online: false }), new Map());
  assert.equal(pending.lastHeartbeatLabel, 'Sin latidos');
  assert.equal(pending.connectionLabel, 'Pendiente de activar', 'activo que nunca envió un latido');
  assert.equal(pending.online, false);
  assert.equal(toAttendanceDeviceRow(device({ state: 'REVOKED', lastHeartbeat: null, online: false }), new Map()).connectionLabel, '—');
  assert.equal(toAttendanceDeviceRow(device({ pairedAt: 'no-fecha' }), new Map()).pairedAtLabel, '—');
});

test('adapter: activos primero y, dentro de cada grupo, el más reciente primero; cuenta activos por sección', () => {
  const rows = toAttendanceDeviceRows([
    device({ id: 1, name: 'A', pairedAt: '2026-10-01T10:00:00Z' }),
    device({ id: 2, name: 'B', state: 'REVOKED', pairedAt: '2026-10-09T10:00:00Z', revokedAt: '2026-10-10T10:00:00Z' }),
    device({ id: 3, name: 'C', pairedAt: '2026-10-05T10:00:00Z', sectionId: 12 }),
  ], sections);
  assert.deepEqual(rows.map(r => r.name), ['C', 'A', 'B']);
  assert.equal(activeDevicesInSection(rows, 10), 1);
  assert.equal(activeDevicesInSection(rows, 12), 1);
  assert.equal(activeDevicesInSection(rows, 99), 0);
});

test('adapter: con dos periodos el selector ofrece solo el vigente, ordenado, y la tabla rotula el periodo anterior', () => {
  const two: SectionResponse[] = [
    { id: 20, academicPeriodId: 1, level: 'PRIMARY', grade: 5, name: 'A', maxCapacity: 30, enrollmentOpen: true, active: true },
    { id: 31, academicPeriodId: 2, level: 'SECONDARY', grade: 2, name: 'B', maxCapacity: 30, enrollmentOpen: true, active: true },
    { id: 30, academicPeriodId: 2, level: 'PRIMARY', grade: 5, name: 'A', maxCapacity: 30, enrollmentOpen: true, active: true },
    { id: 32, academicPeriodId: 2, level: 'PRIMARY', grade: 3, name: 'C', maxCapacity: 30, enrollmentOpen: true, active: true },
    { id: 33, academicPeriodId: 2, level: 'PRIMARY', grade: 3, name: 'B', maxCapacity: 30, enrollmentOpen: true, active: false },
  ];
  const period: PeriodContext = { currentId: 2, names: new Map([[1, '2025'], [2, '2026']]) };
  const options = toSectionOptions(two, period);
  assert.deepEqual(options.map(o => o.value), [32, 30, 31], 'activas del vigente, por nivel, grado y sección');
  assert.deepEqual(toSectionOptions(two), [], 'sin periodo vigente no se ofrece nada');
  const rows = toAttendanceDeviceRows([device({ id: 1, sectionId: 20 }), device({ id: 2, sectionId: 30, pairedAt: '2026-10-21T10:00:00Z' })], two, period);
  assert.equal(rows.find(r => r.sectionId === 20)!.sectionLabel, '5° grado · Primaria · Sección A · 2025');
  assert.equal(rows.find(r => r.sectionId === 30)!.sectionLabel, '5° grado · Primaria · Sección A');
  const unknown = toAttendanceDeviceRows([device({ sectionId: 20 }), device({ id: 2, sectionId: 30 })], two, { currentId: null, names: period.names });
  assert.ok(unknown.every(r => / · 202\d$/.test(r.sectionLabel)), 'sin vigente conocido, siempre con periodo');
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

test('service: list, pair y revoke usan las rutas del backend; pair envía solo sectionId y name recortado', async () => {
  await withAdapter(config => reply(config, config.method === 'get' ? [] : { device: device(), deviceToken: FAKE_TOKEN }, config.url?.endsWith('/revoke') ? 204 : 200), async calls => {
    await attendanceDevicesService.list();
    const created = await attendanceDevicesService.pair({ sectionId: 10, name: '  Lector 1  ', extra: 'x', pairedBy: 9 } as never);
    await attendanceDevicesService.revoke(7);
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/management/attendance-devices');
    assert.equal(calls[1].method, 'post');
    assert.equal(calls[1].url, '/v1/management/attendance-devices');
    assert.deepEqual(JSON.parse(calls[1].data as string), { sectionId: 10, name: 'Lector 1' });
    assert.equal(created.deviceToken, FAKE_TOKEN);
    assert.equal(calls[2].method, 'post');
    assert.equal(calls[2].url, '/v1/management/attendance-devices/7/revoke');
  });
});

test('service: pair y revoke validan sin red', async () => {
  await withAdapter(config => reply(config, {}), async calls => {
    for (const sectionId of [0, -1, 1.5, Number.NaN, '3' as never]) {
      await assert.rejects(attendanceDevicesService.pair({ sectionId, name: 'x' }), AttendanceDeviceValidationError);
    }
    await assert.rejects(attendanceDevicesService.pair({ sectionId: 1, name: '   ' }), AttendanceDeviceValidationError);
    await assert.rejects(attendanceDevicesService.pair({ sectionId: 1, name: 'a'.repeat(101) }), AttendanceDeviceValidationError);
    for (const id of [0, -2, 0.5]) await assert.rejects(attendanceDevicesService.revoke(id), AttendanceDeviceValidationError);
    assert.deepEqual(calls, []);
    await attendanceDevicesService.pair({ sectionId: 1, name: 'a'.repeat(100) });
    assert.equal(calls.length, 1);
  });
});

test('service: mensajes propios por estado y acción; nunca el message ni el token', () => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 400), 'pair'), 'Revisa la sección y el nombre del dispositivo.');
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 403), 'pair'), FORBIDDEN_ACTION_MESSAGE);
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 403), 'revoke'), FORBIDDEN_ACTION_MESSAGE);
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 403), 'list'), 'No tienes permiso para consultar los dispositivos de asistencia.');
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 404), 'pair'), 'La sección ya no está disponible.');
  assert.equal(attendanceDeviceErrorMessage(httpError(config, 404), 'revoke'), 'El dispositivo ya no está disponible.');
  assert.equal(attendanceDeviceErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK', config), 'list'), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  const leaking = httpError(config, 500, { message: 'PRIVATE DETAIL', deviceToken: FAKE_TOKEN });
  for (const action of ['list', 'pair', 'revoke'] as const) {
    const message = attendanceDeviceErrorMessage(leaking, action);
    assert.ok(!message.includes('PRIVATE') && !message.includes(FAKE_TOKEN), message);
  }
  assert.equal(attendanceDeviceErrorMessage(new AttendanceDeviceValidationError('Local.')), 'Local.');
});

// ---------- Mock del backend ----------

function mockBackend(store: MockStore = withUsagePolicyAccepted(createMockStore()), email = 'admin@demo.local', role: 'ADMINISTRADOR' | 'DIRECTIVO' = 'ADMINISTRADOR') {
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken(email, role);
  return (config: InternalAxiosRequestConfig) => mock({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
}

test('mock: lista con tres dispositivos, alta con token ficticio, 400, 404 y revocación idempotente', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  await withAdapter(mockBackend(store), async () => {
    const list = await attendanceDevicesService.list();
    assert.equal(list.length, 3);
    assert.deepEqual(list.map(d => [d.state, d.online]).sort(), [['ACTIVE', false], ['ACTIVE', true], ['REVOKED', false]]);
    const created = await attendanceDevicesService.pair({ sectionId: 10, name: 'Lector nuevo' });
    assert.ok(created.deviceToken.startsWith('MOCK-'));
    assert.equal(created.device.state, 'ACTIVE');
    assert.equal((await attendanceDevicesService.list()).length, 4);
    await assert.rejects(httpClient.post('/v1/management/attendance-devices', { sectionId: 999, name: 'x' }), /404/);
    await assert.rejects(httpClient.post('/v1/management/attendance-devices', { sectionId: 10, name: '' }), /400/);
    await attendanceDevicesService.revoke(created.device.id);
    const first = (await attendanceDevicesService.list()).find(d => d.id === created.device.id)!;
    assert.equal(first.state, 'REVOKED');
    await attendanceDevicesService.revoke(created.device.id);
    assert.equal((await attendanceDevicesService.list()).find(d => d.id === created.device.id)!.revokedAt, first.revokedAt);
    await assert.rejects(httpClient.post('/v1/management/attendance-devices/9999/revoke'), /404/);
  });
});

test('mock: DIRECTIVO recibe 403 en los tres endpoints', async () => {
  await withAdapter(mockBackend(withUsagePolicyAccepted(createMockStore()), 'secretaria@demo.local', 'DIRECTIVO'), async () => {
    await assert.rejects(attendanceDevicesService.list(), /403/);
    await assert.rejects(attendanceDevicesService.pair({ sectionId: 10, name: 'x' }), /403/);
    await assert.rejects(attendanceDevicesService.revoke(1), /403/);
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
  const globals = ['self', 'document', 'HTMLElement', 'navigator'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const doc = { activeElement: null as unknown, body: { style: { overflow: '' } }, getElementById: () => null };
  class Element { focus() { doc.activeElement = this; } querySelectorAll() { return []; } }
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Element });
  let renderer!: ReactTestRenderer;
  await withAdapter(adapter, async calls => {
    try {
      await act(async () => { renderer = create(<AuthContext.Provider value={auth(role)}>{element}</AuthContext.Provider>, { createNodeMock: node => ({ focus: () => { focusLog.push((node.props as { id?: string }).id); } }) }); });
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

const dialogOf = (view: View) => view.byRole('dialog')[0];
async function clickInDialog(view: View, label: string) {
  const node = dialogOf(view).findAllByType('button').find(b => text(b) === label);
  assert.ok(node, label);
  await act(async () => { node.props.onClick(); });
  await view.settle();
}
async function fillPair(view: View, sectionId: string, name: string) {
  await act(async () => { dialogOf(view).findByType('select').props.onChange({ target: { value: sectionId } }); });
  await act(async () => { dialogOf(view).findByType('input').props.onChange({ target: { value: name } }); });
}
const submitPair = async (view: View) => { await act(async () => { dialogOf(view).findByType('form').props.onSubmit({ preventDefault() {} }); }); await view.settle(); };

test('ADMINISTRADOR ve la tabla con los tres dispositivos y sin datos técnicos', async () => {
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(), async view => {
    const t = view.text();
    for (const expected of ['Dispositivos de asistencia', 'Nombre', 'Sección', 'Estado', 'Conexión', 'Último latido', 'Emparejado el', 'Revocado el',
      'Lector Demo Aula 5.° A', 'Activo', 'Revocado', 'Conectado', 'Sin señal', '5° grado · Primaria · Sección A', 'Actualizar', 'Emparejar dispositivo']) {
      assert.ok(t.includes(expected), expected);
    }
    for (const forbidden of ['ACTIVE', 'REVOKED', 'online', 'pairedBy', 'Huella']) assert.ok(!t.includes(forbidden), forbidden);
    const names = view.renderer.root.findAllByType('th').filter(th => th.props.scope === 'row').map(text);
    assert.equal(names[names.length - 1], 'Lector Demo Aula 1.° A', 'el revocado va al final');
    assert.equal(view.renderer.root.findAll(node => String(node.props['aria-label'] ?? '').startsWith('Revocar dispositivo')).length, 2, 'solo los activos se revocan');
  });
});

test('estado de error con Reintentar, y luego la lista', async () => {
  let fail = true;
  const backend = mockBackend();
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', config => (fail ? Promise.reject(httpError(config, 500)) : backend(config)), async view => {
    assert.ok(view.text().includes('No se pudieron cargar los dispositivos de asistencia. Intenta nuevamente.'));
    assert.ok(!view.text().includes('PRIVATE'));
    fail = false;
    await view.click('Reintentar');
    assert.ok(view.text().includes('Lector Demo Aula 5.° A'));
  });
});

test('estado vacío', async () => {
  const backend = mockBackend();
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', config => (config.url?.endsWith('attendance-devices') ? reply(config, []) : backend(config)), async view => {
    assert.ok(view.text().includes('Aún no hay dispositivos emparejados.'));
  });
});

test('estado 403 del backend sin Reintentar', async () => {
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', config => Promise.reject(httpError(config, 403)), async view => {
    assert.ok(view.text().includes('No tienes permiso para consultar los dispositivos de asistencia.'));
    assert.equal(view.button('Reintentar'), undefined);
  });
});

test('DIRECTIVO no ve la vista y no se llama a ningún servicio', async () => {
  await mount(<VistaDispositivosAsistencia />, 'DIRECTIVO', mockBackend(), async view => {
    assert.ok(view.text().includes('No tienes permiso para gestionar los dispositivos de asistencia.'));
    assert.equal(view.button('Emparejar dispositivo'), undefined);
    assert.deepEqual(view.calls, []);
  });
});

test('Actualizar vuelve a consultar sin sondeo automático', async () => {
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(), async view => {
    const gets = () => view.calls.filter(c => c.url?.endsWith('attendance-devices')).length;
    assert.equal(gets(), 1);
    await view.settle();
    assert.equal(gets(), 1, 'sin sondeo');
    await view.click('Actualizar');
    assert.equal(gets(), 2);
  });
});

test('emparejar muestra el código una sola vez, lo copia y lo descarta al cerrar', async () => {
  const written: string[] = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (value: string) => { written.push(value); } } } });
  const logged: unknown[][] = [];
  const originalLog = console.log; const originalError = console.error;
  console.log = (...args) => { logged.push(args); }; console.error = (...args) => { logged.push(args); };
  const store = withUsagePolicyAccepted(createMockStore());
  try {
    await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(store), async view => {
      await view.click('Emparejar dispositivo');
      assert.ok(text(dialogOf(view)).includes('Emparejar dispositivo'));
      await fillPair(view, '10', 'Lector prueba');
      assert.ok(text(dialogOf(view)).includes('Esta sección ya tiene 1 dispositivo activo'), 'aviso no bloqueante');
      await submitPair(view);
      const posts = view.calls.filter(c => c.method === 'post');
      assert.equal(posts.length, 1);
      assert.deepEqual(JSON.parse(posts[0].data as string), { sectionId: 10, name: 'Lector prueba' });
      const token = store.attendanceDevices[store.attendanceDevices.length - 1];
      const dialogText = text(dialogOf(view));
      assert.ok(dialogText.includes(mockDeviceToken(token.id)), 'se muestra el código');
      assert.ok(dialogText.includes('No se volverá a mostrar'));
      assert.equal(view.byRole('dialog').length, 1);
      assert.equal(view.calls.filter(c => c.url?.endsWith('attendance-devices') && c.method === 'get').length, 2, 'recargó la lista');
      await view.click('Copiar');
      assert.deepEqual(written, [mockDeviceToken(token.id)]);
      assert.ok(text(dialogOf(view)).includes('Código copiado.'));
      const tokenDialog = dialogOf(view);
      assert.equal(tokenDialog.findAllByType('button').some(b => b.props['aria-label'] === 'Cerrar código del dispositivo'), false, 'sin X');
      assert.ok(text(tokenDialog).includes('no lo compartas por chat ni correo'));
      await act(async () => { tokenDialog.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
      assert.equal(view.byRole('dialog').length, 1, 'Escape no cierra el código');
      await view.click('Listo');
      assert.equal(view.byRole('dialog').length, 0);
      assert.ok(!view.text().includes('MOCK-TOKEN'), 'el código desaparece al cerrar');
      assert.ok(!JSON.stringify(view.renderer.toJSON()).includes('MOCK-TOKEN'));
      assert.ok(view.text().includes('Lector prueba'));
    });
  } finally { console.log = originalLog; console.error = originalError; Reflect.deleteProperty(globalThis, 'navigator'); }
  assert.ok(!JSON.stringify(logged).includes('MOCK-TOKEN'), 'el código no se registra en consola');
});

test('Copiar maneja el fallo del portapapeles con un mensaje', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async () => { throw new Error('denegado'); } } } });
  try {
    await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(), async view => {
      await view.click('Emparejar dispositivo');
      await fillPair(view, '11', 'Otro lector');
      await submitPair(view);
      await view.click('Copiar');
      assert.ok(text(dialogOf(view)).includes('No se pudo copiar.'));
    });
  } finally { Reflect.deleteProperty(globalThis, 'navigator'); }
});

test('emparejar con 404 de sección muestra el mensaje propio y conserva el diálogo', async () => {
  const backend = mockBackend();
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', config => (config.method === 'post' ? Promise.reject(httpError(config, 404)) : backend(config)), async view => {
    await view.click('Emparejar dispositivo');
    await fillPair(view, '10', 'Lector');
    await submitPair(view);
    assert.ok(text(dialogOf(view)).includes('La sección ya no está disponible.'));
    assert.ok(!view.text().includes('PRIVATE'));
  });
});

test('emparejar: doble envío genera una sola petición y el botón queda deshabilitado', async () => {
  const backend = mockBackend();
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', async config => { if (config.method === 'post') await new Promise(r => setTimeout(r, 20)); return backend(config); }, async view => {
    await view.click('Emparejar dispositivo');
    await fillPair(view, '10', 'Lector');
    const form = dialogOf(view).findByType('form');
    await act(async () => { form.props.onSubmit({ preventDefault() {} }); form.props.onSubmit({ preventDefault() {} }); });
    const save = dialogOf(view).findAllByType('button').find(b => text(b) === 'Emparejando...')!;
    assert.equal(save.props.disabled, true);
    await view.settle();
    assert.equal(view.calls.filter(c => c.method === 'post').length, 1);
  });
});

test('el nombre admite 100 caracteres (maxLength) y un nombre vacío no sale a la red', async () => {
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(), async view => {
    await view.click('Emparejar dispositivo');
    assert.equal(dialogOf(view).findByType('input').props.maxLength, 100);
    await fillPair(view, '10', '   ');
    await submitPair(view);
    assert.ok(text(dialogOf(view)).includes('El nombre debe tener entre 1 y 100 caracteres.'));
    assert.equal(view.calls.filter(c => c.method === 'post').length, 0);
  });
});

const focusLog: Array<string | undefined> = [];
test('revocar pide confirmación, envía una sola petición y recarga; cancelar no revoca', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', mockBackend(store), async view => {
    const revokeButton = () => view.renderer.root.findAll(node => node.props['aria-label'] === 'Revocar dispositivo Lector Demo Aula 5.° A')[0];
    await act(async () => { revokeButton().props.onClick(); });
    assert.ok(text(dialogOf(view)).includes('¿Revocar el dispositivo «Lector Demo Aula 5.° A»'));
    await clickInDialog(view, 'Cancelar');
    assert.equal(view.calls.filter(c => c.method === 'post').length, 0);
    await act(async () => { revokeButton().props.onClick(); });
    await clickInDialog(view, 'Revocar');
    const posts = view.calls.filter(c => c.method === 'post');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/v1/management/attendance-devices/1/revoke');
    assert.equal(store.attendanceDevices.find(d => d.id === 1)!.state, 'REVOKED');
    assert.equal(view.byRole('dialog').length, 0);
    assert.equal(view.renderer.root.findAll(node => node.props['aria-label'] === 'Revocar dispositivo Lector Demo Aula 5.° A').length, 0);
    assert.equal(focusLog[focusLog.length - 1], 'refresh-devices', 'el foco pasa a «Actualizar»');
  });
});

test('revocar con 404 muestra el mensaje propio y recarga la lista', async () => {
  const backend = mockBackend();
  await mount(<VistaDispositivosAsistencia />, 'ADMINISTRADOR', config => (config.method === 'post' ? Promise.reject(httpError(config, 404)) : backend(config)), async view => {
    await act(async () => { view.renderer.root.findAll(node => node.props['aria-label'] === 'Revocar dispositivo Lector Demo Aula 5.° A')[0].props.onClick(); });
    await clickInDialog(view, 'Revocar');
    assert.ok(text(dialogOf(view)).includes('El dispositivo ya no está disponible.'));
    assert.equal(view.calls.filter(c => c.method === 'get' && c.url?.endsWith('attendance-devices')).length, 2);
  });
});

test('menú lateral: el ítem «Dispositivos de asistencia» solo lo ve el ADMINISTRADOR y «Huella Digital» ya no existe', async () => {
  const links = async (role: Auth['role']) => {
    let out: string[] = [];
    await mount(<PathnameContext.Provider value="/administrador"><AdminSidebar /></PathnameContext.Provider>, role, mockBackend(), async view => {
      out = view.renderer.root.findAllByType('a').map(a => `${text(a)}|${a.props.href}`);
    });
    return out;
  };
  const admin = await links('ADMINISTRADOR');
  assert.ok(admin.some(l => l.includes('Dispositivos de asistencia|/administrador/dispositivos')));
  assert.ok(!admin.some(l => l.includes('Huella') || l.includes('registroHuella')));
  const director = await links('DIRECTIVO');
  assert.ok(!director.some(l => l.includes('Dispositivos de asistencia')));
});

test('R10: no quedan la ruta ni los componentes de «Huella Digital»', () => {
  for (const path of ['src/app/administrador/(sistema)/registroHuella', 'feature/admin/vistas/(sistema)/huella', 'feature/admin/component/cardGradoHuella.tsx']) {
    assert.equal(fs.existsSync(path), false, path);
  }
  assert.equal(fs.existsSync('src/app/administrador/(sistema)/dispositivos/page.tsx'), true);
});
