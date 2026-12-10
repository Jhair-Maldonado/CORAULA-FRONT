import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaDispositivo from '../feature/dispositivo/vistas/vistaDispositivo';
import VistaActivarDispositivo from '../feature/dispositivo/vistas/vistaActivarDispositivo';
import VistaLectorDispositivo from '../feature/dispositivo/vistas/vistaLectorDispositivo';
import { AuthContext } from '../src/contexts/AuthContext';
import { PasswordChangeGate } from '../src/components/PasswordChangeGate';
import { UsagePolicyGate } from '../src/components/UsagePolicyGate';
import httpClient, { MOCK_ADAPTER_MARK, UNAUTHORIZED_EVENT } from '../src/services/httpClient';
import deviceHttpClient from '../src/services/device/deviceHttpClient';
import { deviceAttendanceService, deviceErrorKind, deviceRetryAfterMs, DeviceValidationError } from '../src/services/device/deviceAttendanceService';
import { DEVICE_TOKEN_STORAGE_KEY, deviceTokenStore, isDeviceTokenFormat } from '../src/services/device/deviceTokenStore';
import {
  DEVICE_DEFAULT_REJECTION_RATE, DEVICE_MOCK_SCHEDULE_ID, effectiveRejectionRate, isRejectionRateAdjustable,
} from '../src/config/deviceConfig';
import { DEVICE_NAME_FALLBACK, formatDeviceTime, toActivationErrorMessage, toCaptureErrorView, toCaptureView, toDeviceName } from '../src/adapters/deviceAttendanceAdapter';
import { useDeviceHeartbeat, type UseDeviceHeartbeat } from '../src/hooks/useDeviceHeartbeat';
import { useDeviceCapture, type UseDeviceCapture } from '../src/hooks/useDeviceCapture';
import { createMockAdapter, MOCK_ROUTES } from '../src/mocks/http/mockAdapter';
import { createMockStore, mockDeviceToken, type MockStore } from '../src/mocks/http/fixtures/shared';
import { MOCK_DEVICE_STUDENT_CODES, MOCK_DEVICE_OPEN_SESSION, setMockDeviceSession } from '../src/mocks/http/fixtures/dispositivo';
import { withAuth, jwt } from './helpers/authHarness';
import { cargarMatriz } from './helpers/permisosMatriz';
import { DEVICE_ROUTE, isDeviceRoute } from '../src/utils/authRoutes';
import type { DeviceCaptureResponse } from '../src/types/deviceAttendanceApi';

// FRONT #183 (BIO-SIM-PANTALLA): lector simulado en /dispositivo. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const TOKEN = mockDeviceToken(1);
const REVOKED_TOKEN = mockDeviceToken(3);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const originalDeviceAdapter = deviceHttpClient.defaults.adapter;

// ---------- Navegador simulado ----------

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    get length() { return values.size; }, clear: () => values.clear(), getItem: (k: string) => values.get(k) ?? null,
    key: (i: number) => [...values.keys()][i] ?? null, removeItem: (k: string) => { values.delete(k); }, setItem: (k: string, v: string) => { values.set(k, v); },
  } as Storage;
}

interface Browser {
  storage: Storage;
  window: EventTarget;
  logs: unknown[][];
  setVisibility: (state: 'visible' | 'hidden') => void;
}

/**
 * Entradas de consola emitidas por la aplicación. Excluye solo los `ExperimentalWarning` que Node 22 imprime
 * al activar `mock.timers`; no son de la aplicación y en versiones más nuevas de Node ya no aparecen.
 */
function appLogs(browser: Browser): unknown[][] {
  return browser.logs.filter(entry => !entry.some(arg => String(arg).includes('ExperimentalWarning')));
}

/** `window`, `document`, `localStorage` y consola simulados. Restaura todo al terminar y descarta cualquier credencial en prueba. */
async function withBrowser(initial: Record<string, string>, run: (browser: Browser) => Promise<void>): Promise<void> {
  const names = ['window', 'document', 'localStorage', 'sessionStorage', 'self'];
  const saved = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const storage = fakeStorage(initial);
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(window, { localStorage: storage, location: { href: 'http://localhost:3000/dispositivo', replace() {} } }) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  const logs: unknown[][] = [];
  const originals = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const level of Object.keys(originals) as Array<keyof typeof originals>) console[level] = (...args: unknown[]) => { if (!String(args[0]).startsWith('react-test-renderer is deprecated')) logs.push(args); };
  try {
    await run({
      storage, window, logs,
      setVisibility: state => { document.visibilityState = state; document.dispatchEvent(new Event('visibilitychange')); },
    });
  } finally {
    Object.assign(console, originals);
    deviceTokenStore.discardCandidate();
    deviceHttpClient.defaults.adapter = originalDeviceAdapter;
    mock.timers.reset();
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
  }
}

const response = (config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse =>
  ({ status, data, config, statusText: 'OK', headers: new AxiosHeaders() });
function httpFailure(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, response(config, data, status));
}
const networkFailure = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', 'ERR_NETWORK', config);

interface Recorded { method: string; url: string; headers: Record<string, string>; body: unknown; withCredentials: boolean | undefined }
function record(config: InternalAxiosRequestConfig): Recorded {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(AxiosHeaders.from(config.headers).toJSON())) headers[name.toLowerCase()] = String(value);
  return { method: String(config.method), url: String(config.url), headers, body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data, withCredentials: config.withCredentials };
}

/** Adaptador del cliente del dispositivo: el mock del backend con latencia cero, y registro de lo enviado. */
function useMockBackend(store: MockStore = createMockStore()): Recorded[] {
  const calls: Recorded[] = [];
  const backend = createMockAdapter({ latencyMs: 0, store });
  deviceHttpClient.defaults.adapter = async config => { calls.push(record(config)); return backend(config); };
  return calls;
}

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');
const flush = async () => { await act(async () => { await new Promise(resolve => setImmediate(resolve)); }); };
const router: AppRouterInstance = { back() {}, forward() {}, refresh() {}, prefetch() {}, bfcacheId: 'device', push() {}, replace() {} };

async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); });
  return renderer;
}
async function click(renderer: ReactTestRenderer, label: string) {
  const target = renderer.root.findAllByType('button').find(node => text(node) === label);
  assert.ok(target, `falta el botón «${label}»`);
  await act(async () => { target.props.onClick(); });
}
const inputById = (renderer: ReactTestRenderer, id: string) => renderer.root.findAll(node => node.type === 'input' && node.props.id === id)[0];
async function type(renderer: ReactTestRenderer, id: string, value: string) { await act(async () => { inputById(renderer, id).props.onChange({ target: { value } }); }); }
async function submit(renderer: ReactTestRenderer) { await act(async () => { await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); }); }
const status = (renderer: ReactTestRenderer) => text(renderer.root.findAll(node => node.props.role === 'status' && node.props['aria-live'] === 'polite')[0]);
const sensorState = (renderer: ReactTestRenderer) => renderer.root.findAll(node => node.props['data-sensor-state'])[0].props['data-sensor-state'];
const advance = async (ms: number) => { await act(async () => { mock.timers.tick(ms); }); await act(async () => { await Promise.resolve(); }); await act(async () => { await Promise.resolve(); }); };

// ---------- Credencial y formato ----------

test('formato de la credencial: 43 caracteres base64url; el almacén descarta lo inválido', async () => {
  assert.equal(isDeviceTokenFormat(TOKEN), true);
  assert.equal(TOKEN.length, 43);
  assert.equal(isDeviceTokenFormat('x'.repeat(42)), false);
  assert.equal(isDeviceTokenFormat('x'.repeat(44)), false);
  assert.equal(isDeviceTokenFormat(`${'x'.repeat(42)} `), false);
  assert.equal(isDeviceTokenFormat(`${'x'.repeat(42)}+`), false);
  assert.equal(isDeviceTokenFormat(`${'x'.repeat(42)}\n`), false);
  assert.equal(isDeviceTokenFormat(null), false);
  assert.equal(isDeviceTokenFormat(42), false);
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: 'corrupto' }, async browser => {
    assert.equal(deviceTokenStore.get(), null);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null, 'el valor inválido se borra');
    assert.equal(deviceTokenStore.set('corto'), false);
    assert.equal(deviceTokenStore.set(TOKEN), true);
    assert.equal(deviceTokenStore.get(), TOKEN);
    assert.equal(deviceTokenStore.tryCandidate('corto'), false);
    assert.equal(deviceTokenStore.tryCandidate(REVOKED_TOKEN), true);
    assert.equal(deviceTokenStore.current(), REVOKED_TOKEN, 'la credencial en prueba tiene prioridad');
    assert.equal(deviceTokenStore.get(), TOKEN, 'y aún no se guardó');
    deviceTokenStore.discardCandidate();
    assert.equal(deviceTokenStore.current(), TOKEN);
    deviceTokenStore.clear();
    assert.equal(deviceTokenStore.current(), null);
    assert.equal(deviceTokenStore.commitCandidate(), false);
  });
});

// ---------- Cliente separado ----------

test('cliente del dispositivo: sin Authorization aunque haya sesión de usuario, con X-Device-Token y sin cookies', async () => {
  await withBrowser({ token: 'jwt-ficticio', role: 'ADMINISTRADOR', [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    const calls = useMockBackend();
    await deviceAttendanceService.heartbeat();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers['x-device-token'], TOKEN);
    assert.equal(calls[0].headers.authorization, undefined);
    assert.equal(calls[0].headers['idempotency-key'], undefined);
    assert.equal(calls[0].withCredentials, false);
    assert.equal(calls[0].url.includes(TOKEN), false, 'la credencial no viaja en la URL');
    assert.equal(deviceHttpClient.defaults.withCredentials, false);
    // El cliente de usuario, en cambio, sí envía el Bearer y no el X-Device-Token.
    let userHeaders: Record<string, string> = {};
    const originalAdapter = httpClient.defaults.adapter;
    httpClient.defaults.adapter = async config => { userHeaders = record(config).headers; return response(config, {}); };
    try { await httpClient.get('/v1/x'); } finally { httpClient.defaults.adapter = originalAdapter; }
    assert.equal(userHeaders.authorization, 'Bearer jwt-ficticio');
    assert.equal(userHeaders['x-device-token'], undefined);
  });
});

test('cliente del dispositivo: un 401 no dispara auth:unauthorized ni toca la sesión de usuario', async () => {
  await withBrowser({ token: 'jwt-ficticio', role: 'ADMINISTRADOR', [DEVICE_TOKEN_STORAGE_KEY]: REVOKED_TOKEN }, async browser => {
    const events: string[] = [];
    browser.window.addEventListener(UNAUTHORIZED_EVENT, () => events.push('unauthorized'));
    useMockBackend();
    await assert.rejects(deviceAttendanceService.heartbeat(), error => deviceErrorKind(error) === 'unauthorized');
    assert.deepEqual(events, []);
    assert.equal(browser.storage.getItem('token'), 'jwt-ficticio');
    assert.equal(browser.storage.getItem('role'), 'ADMINISTRADOR');
  });
});

test('cliente del dispositivo: sin credencial no hay petición y el error es unauthorized', async () => {
  await withBrowser({ token: 'jwt-ficticio' }, async () => {
    const calls = useMockBackend();
    await assert.rejects(deviceAttendanceService.heartbeat(), error => deviceErrorKind(error) === 'unauthorized');
    assert.equal(calls.length, 0);
  });
});

test('fuera de MOCK el cliente del dispositivo no instala el adaptador simulado, con la misma condición que httpClient', () => {
  assert.equal((originalDeviceAdapter as unknown as Record<string, unknown>)[MOCK_ADAPTER_MARK], undefined);
  const condition = "process.env.NEXT_PUBLIC_APP_MODE === 'MOCK'\n  || (!process.env.NEXT_PUBLIC_APP_MODE && process.env.NEXT_PUBLIC_USE_MOCKS === 'true')";
  for (const file of ['src/services/device/deviceHttpClient.ts', 'src/services/httpClient.ts']) {
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n').includes(condition), file);
  }
});

test('la credencial no aparece en URL, consola, errores ni en la pantalla', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async browser => {
    const calls: Recorded[] = [];
    const kinds = ['unauthorized', 'scope', 'closed', 'duplicate', 'invalid', 'network', 'server'] as const;
    const statuses: Array<[number, Record<string, unknown>]> = [
      [401, {}], [403, {}], [409, { code: 'ATTENDANCE_SESSION_CLOSED' }], [409, { code: 'ATTENDANCE_ALREADY_RECORDED' }], [400, {}], [0, {}], [500, {}],
    ];
    const titles: string[] = [];
    for (const [index, [code, data]] of statuses.entries()) {
      deviceHttpClient.defaults.adapter = async config => {
        calls.push(record(config));
        throw code === 0 ? networkFailure(config) : httpFailure(config, code, { ...data, message: `detalle ${TOKEN}` });
      };
      await assert.rejects(deviceAttendanceService.capture({ scheduleId: 9001, studentCode: 'C26000057', result: 'SUCCESS', latencyMs: 900 }), (error: unknown) => {
        assert.equal(deviceErrorKind(error), kinds[index]);
        titles.push(toCaptureErrorView(deviceErrorKind(error)).title);
        return true;
      });
    }
    // Activación con la credencial: el backend la rechaza con un cuerpo que la repite.
    deviceTokenStore.clear();
    deviceHttpClient.defaults.adapter = async config => { calls.push(record(config)); throw httpFailure(config, 401, { message: `detalle ${TOKEN}` }); };
    const renderer = await render(<VistaActivarDispositivo onActivated={() => {}} />);
    await type(renderer, 'device-code', TOKEN);
    await submit(renderer);
    await flush();
    assert.match(text(renderer.root), /no es válido o ya fue revocado/);
    const everything = JSON.stringify([calls.map(c => [c.url, c.body]), browser.logs, titles, text(renderer.root)]);
    assert.equal(everything.includes(TOKEN), false);
    assert.equal(everything.includes('PRIVATE'), false);
    assert.equal(appLogs(browser).length, 0, 'nada en la consola: ' + JSON.stringify(appLogs(browser)).slice(0, 300));
    await act(async () => { renderer.unmount(); });
  });
});

// ---------- Servicio ----------

test('capture envía solo los cuatro campos y valida sin red', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    const calls = useMockBackend();
    const reply = await deviceAttendanceService.capture({
      scheduleId: DEVICE_MOCK_SCHEDULE_ID, studentCode: `  ${MOCK_DEVICE_STUDENT_CODES.present}  `, result: 'SUCCESS', latencyMs: 1200, extra: 'no', deviceToken: TOKEN,
    } as never);
    assert.equal(reply.status, 'PRESENTE');
    assert.deepEqual(calls[0].body, { scheduleId: DEVICE_MOCK_SCHEDULE_ID, studentCode: 'C26000057', result: 'SUCCESS', latencyMs: 1200 });
    assert.equal(calls[0].url, '/v1/devices/attendance/captures');
    const before = calls.length;
    const bad: Array<Partial<Parameters<typeof deviceAttendanceService.capture>[0]>> = [
      { scheduleId: 0 }, { scheduleId: 1.5 }, { scheduleId: -1 }, { scheduleId: '9' as never }, { studentCode: '' }, { studentCode: '   ' }, { studentCode: 'x'.repeat(51) },
      { result: 'OTRO' as never }, { latencyMs: -1 }, { latencyMs: 1.5 }, { latencyMs: Number.NaN },
    ];
    for (const override of bad) {
      await assert.rejects(
        deviceAttendanceService.capture({ scheduleId: 9001, studentCode: 'C26000057', result: 'SUCCESS', latencyMs: 10, ...override }),
        DeviceValidationError, JSON.stringify(override),
      );
    }
    assert.equal(calls.length, before, 'ninguna petición');
  });
});

test('deviceErrorKind clasifica por estado y code, nunca por message', () => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const kind = (code: number, data?: unknown) => deviceErrorKind(httpFailure(config, code, data));
  assert.equal(kind(401), 'unauthorized');
  assert.equal(kind(403), 'scope');
  assert.equal(kind(400), 'invalid');
  assert.equal(kind(409, { code: 'ATTENDANCE_SESSION_CLOSED' }), 'closed');
  assert.equal(kind(409, { code: 'ATTENDANCE_ALREADY_RECORDED' }), 'duplicate');
  assert.equal(kind(409, { code: 'OTRO' }), 'server');
  assert.equal(kind(409, { message: 'ATTENDANCE_SESSION_CLOSED' }), 'server');
  assert.equal(kind(409, null), 'server');
  assert.equal(kind(500), 'server');
  assert.equal(deviceErrorKind(networkFailure(config)), 'network');
  assert.equal(deviceErrorKind(new DeviceValidationError('x')), 'invalid');
  assert.equal(deviceErrorKind(new Error('boom')), 'server');
  assert.equal(deviceErrorKind(null), 'server');
});

// ---------- Adapter ----------

test('adapter: PRESENTE, TARDANZA, FAILURE y nulos (R11)', () => {
  const ok = (over: Partial<DeviceCaptureResponse>): DeviceCaptureResponse => ({ result: 'SUCCESS', attendanceId: 5, status: 'PRESENTE', recordedAt: '2026-10-21T13:05:00Z', ...over });
  assert.deepEqual(toCaptureView(ok({})), { tone: 'success', title: 'Registrado · 08:05', time: '08:05' });
  assert.deepEqual(toCaptureView(ok({ status: 'TARDANZA' })), { tone: 'late', title: 'Registrado con tardanza · 08:05', time: '08:05' });
  assert.deepEqual(toCaptureView(ok({ result: 'FAILURE', attendanceId: null, status: null })), { tone: 'failure', title: 'No reconocido, intente de nuevo', time: '' });
  assert.equal(toCaptureView(ok({ recordedAt: null })).title, 'Registrado');
  assert.equal(toCaptureView(ok({ recordedAt: 'no-fecha' })).title, 'Registrado');
  assert.equal(toCaptureView(ok({ status: null })).title, 'Registrado · 08:05', 'éxito sin estado');
  assert.equal(toCaptureView(null).tone, 'failure');
  assert.equal(toCaptureView(undefined).title, 'No reconocido, intente de nuevo');
  assert.equal(toCaptureView({} as DeviceCaptureResponse).tone, 'failure');
  for (const view of [toCaptureView(ok({})), toCaptureView(ok({ status: 'TARDANZA' }))]) assert.ok(!/PRESENTE|TARDANZA|SUCCESS|T\d\d:|Z$/.test(view.title), view.title);
  assert.equal(formatDeviceTime('2026-10-21T05:00:00Z'), '00:00', 'hora de Lima (UTC-5), 24 h');
  assert.equal(formatDeviceTime(''), '');
  assert.equal(formatDeviceTime(null), '');
});

test('adapter: errores de captura, activación y nombre', () => {
  assert.equal(toCaptureErrorView('duplicate').title, 'Ya estaba registrado');
  assert.equal(toCaptureErrorView('closed').title, 'No hay clase abierta en este momento');
  assert.equal(toCaptureErrorView('scope').title, 'Código no reconocido en esta aula');
  assert.equal(toCaptureErrorView('invalid').tone, 'failure');
  assert.equal(toCaptureErrorView('network').tone, 'failure');
  assert.equal(toCaptureErrorView('server').tone, 'failure');
  assert.equal(toCaptureErrorView('duplicate').tone, 'info');
  assert.match(toActivationErrorMessage('unauthorized'), /revocado/);
  assert.match(toActivationErrorMessage('network'), /conectar/);
  assert.match(toActivationErrorMessage('server'), /No se pudo activar/);
  assert.equal(toDeviceName({ name: '  Lector Demo  ' }), 'Lector Demo');
  assert.equal(toDeviceName({ name: '   ' }), DEVICE_NAME_FALLBACK);
  assert.equal(toDeviceName(null), DEVICE_NAME_FALLBACK);
  assert.equal(toDeviceName({ name: null as never }), DEVICE_NAME_FALLBACK);
});

// ---------- Mock del backend ----------

test('mock: latido y capturas responden como el backend (200, 400, 401, 403, 409)', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    const store = createMockStore();
    useMockBackend(store);
    const view = await deviceAttendanceService.heartbeat();
    assert.deepEqual(Object.keys(view).sort(), ['id', 'lastHeartbeat', 'name', 'online', 'pairedAt', 'pairedBy', 'revokedAt', 'sectionId', 'state']);
    assert.equal(view.online, true);
    const capture = (studentCode: string, result: 'SUCCESS' | 'FAILURE' = 'SUCCESS', scheduleId = DEVICE_MOCK_SCHEDULE_ID) =>
      deviceAttendanceService.capture({ scheduleId, studentCode, result, latencyMs: 900 });
    const kindOf = async (promise: Promise<unknown>) => { try { await promise; return 'ok'; } catch (error) { return deviceErrorKind(error); } };
    const failure = await capture('C26000057', 'FAILURE');
    assert.deepEqual([failure.result, failure.attendanceId, failure.status], ['FAILURE', null, null]);
    const present = await capture(MOCK_DEVICE_STUDENT_CODES.present);
    assert.equal(present.result, 'SUCCESS');
    assert.equal(present.status, 'PRESENTE');
    assert.equal(typeof present.attendanceId, 'number');
    assert.equal((await capture(MOCK_DEVICE_STUDENT_CODES.late)).status, 'TARDANZA');
    assert.equal(await kindOf(capture(MOCK_DEVICE_STUDENT_CODES.present)), 'duplicate', 'segundo registro del mismo alumno');
    assert.equal(await kindOf(capture(MOCK_DEVICE_STUDENT_CODES.duplicate)), 'duplicate');
    assert.equal(await kindOf(capture(MOCK_DEVICE_STUDENT_CODES.closed)), 'closed');
    assert.equal(await kindOf(capture(MOCK_DEVICE_STUDENT_CODES.otherSection)), 'scope');
    assert.equal(await kindOf(capture('C99999999')), 'scope');
    assert.equal(await kindOf(capture('C26000057', 'SUCCESS', 4)), 'closed');
    // 400: se envía directo con el cliente (el servicio ya valida antes de salir).
    await assert.rejects(
      deviceHttpClient.post('/v1/devices/attendance/captures', { scheduleId: 0, studentCode: 'x', result: 'SUCCESS', latencyMs: 1 }),
      error => deviceErrorKind(error) === 'invalid',
    );
    // 401: credencial revocada, desconocida, ausente o con dos cabeceras (valor combinado).
    const backend = createMockAdapter({ latencyMs: 0, store });
    for (const token of [REVOKED_TOKEN, mockDeviceToken(99), `${TOKEN}, ${TOKEN}`, undefined]) {
      const headers = new AxiosHeaders(token ? { 'X-Device-Token': token } : {});
      const failure401 = await backend({ method: 'post', url: '/v1/devices/heartbeat', headers } as InternalAxiosRequestConfig).catch((error: AxiosError) => error.response);
      assert.equal(failure401?.status, 401);
      assert.equal((failure401?.data as { code?: string }).code, undefined, '401 sin code');
    }
    assert.ok(MOCK_ROUTES.some(route => route.pattern === '/v1/devices/heartbeat' && !route.roles));
  });
});

test('mock: el código de un dispositivo emparejado tiene 43 caracteres válidos, activa el lector y revocarlo lo invalida', async () => {
  await withBrowser({}, async () => {
    const store = createMockStore();
    const calls = useMockBackend(store);
    store.attendanceDevices.push({ id: 20, sectionId: 10, name: 'Lector nuevo', state: 'ACTIVE', pairedBy: 1, pairedAt: store.now().toISOString(), revokedAt: null, lastHeartbeat: null, online: false });
    assert.equal(isDeviceTokenFormat(mockDeviceToken(20)), true);
    assert.match(mockDeviceToken(20), /^MOCK-TOKEN-NO-REAL-/);
    deviceTokenStore.tryCandidate(mockDeviceToken(20));
    assert.equal((await deviceAttendanceService.heartbeat()).name, 'Lector nuevo');
    store.attendanceDevices.find(device => device.id === 20)!.state = 'REVOKED';
    await assert.rejects(deviceAttendanceService.heartbeat(), error => deviceErrorKind(error) === 'unauthorized');
    assert.equal(calls.length, 2);
  });
});

// ---------- Latido ----------

function HeartbeatProbe({ out, onRevoked }: { out: { current?: UseDeviceHeartbeat }; onRevoked: () => void }) {
  Object.assign(out, { current: useDeviceHeartbeat(true, onRevoked) });
  return null;
}
async function mountHeartbeat(onRevoked: () => void) {
  const out: { current?: UseDeviceHeartbeat } = {};
  const renderer = await render(<HeartbeatProbe out={out} onRevoked={onRevoked} />);
  return { out, renderer };
}

test('latido: inmediato, cada 30 s, retroceso 30 s y luego 60 s (tope), y vuelve a línea', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const times: number[] = [];
    let elapsed = 0;
    let failing = false;
    deviceHttpClient.defaults.adapter = async config => {
      times.push(elapsed);
      if (failing) throw networkFailure(config);
      return response(config, { id: 1, sectionId: 10, name: 'Lector Demo', state: 'ACTIVE', pairedBy: 1, pairedAt: '', revokedAt: null, lastHeartbeat: null, online: true });
    };
    const step = async (ms: number) => { elapsed += ms; await advance(ms); };
    const { out, renderer } = await mountHeartbeat(() => assert.fail('no debe revocarse'));
    await advance(0);
    assert.deepEqual(times, [0], 'latido inmediato');
    assert.equal(out.current?.phase, 'online');
    assert.equal(out.current?.deviceName, 'Lector Demo');
    await step(29_999);
    assert.equal(times.length, 1);
    await step(1);
    assert.deepEqual(times, [0, 30_000], 'cada 30 s');
    failing = true;
    await step(30_000);
    assert.equal(out.current?.phase, 'offline');
    assert.deepEqual(times, [0, 30_000, 60_000]);
    await step(29_999);
    assert.equal(times.length, 3, 'primer reintento a los 30 s');
    await step(1);
    assert.deepEqual(times, [0, 30_000, 60_000, 90_000]);
    await step(59_999);
    assert.equal(times.length, 4, 'el siguiente espera 60 s');
    await step(1);
    assert.equal(times[4], 150_000);
    await step(60_000);
    assert.equal(times[5], 210_000, 'el tope es 60 s');
    failing = false;
    await step(60_000);
    assert.equal(out.current?.phase, 'online');
    await step(30_000);
    assert.equal(times[times.length - 1] - times[times.length - 2], 30_000, 'recuperado: vuelve a 30 s');
    await act(async () => { renderer.unmount(); });
    const count = times.length;
    await advance(120_000);
    assert.equal(times.length, count, 'sin latidos tras desmontar');
  });
});

test('latido: se pausa con la pestaña oculta y envía uno inmediato al volver o con el evento online', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async browser => {
    mock.timers.enable({ apis: ['setTimeout'] });
    let count = 0;
    deviceHttpClient.defaults.adapter = async config => { count += 1; return response(config, { name: 'Lector Demo' }); };
    const { out, renderer } = await mountHeartbeat(() => {});
    await advance(0);
    assert.equal(count, 1);
    await act(async () => { browser.setVisibility('hidden'); });
    await advance(120_000);
    assert.equal(count, 1, 'oculta: no hay latidos');
    await act(async () => { browser.setVisibility('visible'); });
    await advance(0);
    assert.equal(count, 2, 'al volver visible: inmediato');
    await act(async () => { browser.window.dispatchEvent(new Event('online')); });
    await advance(0);
    assert.equal(count, 3, 'evento online: inmediato');
    await act(async () => { browser.window.dispatchEvent(new Event('offline')); });
    assert.equal(out.current?.phase, 'offline');
    await advance(30_000);
    assert.equal(out.current?.phase, 'online');
    await act(async () => { renderer.unmount(); });
  });
});

test('latido: un 401 borra la credencial, avisa y deja de latir', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: REVOKED_TOKEN, token: 'jwt-ficticio' }, async browser => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const calls = useMockBackend();
    let revoked = 0;
    const { renderer } = await mountHeartbeat(() => { revoked += 1; });
    await advance(0);
    assert.equal(revoked, 1);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null);
    assert.equal(browser.storage.getItem('token'), 'jwt-ficticio', 'la sesión de usuario no se toca');
    await advance(180_000);
    assert.equal(calls.length, 1);
    await act(async () => { renderer.unmount(); });
  });
});

// ---------- Captura ----------

function CaptureProbe({ out, ...options }: { out: { current?: UseDeviceCapture } } & Parameters<typeof useDeviceCapture>[0]) {
  Object.assign(out, { current: useDeviceCapture(options) });
  return null;
}

test('tasa de rechazo: 1 % por defecto y ajustable solo fuera de PRODUCCIÓN', () => {
  assert.equal(DEVICE_DEFAULT_REJECTION_RATE, 0.01);
  assert.equal(effectiveRejectionRate(undefined), 0.01);
  assert.equal(effectiveRejectionRate(0.5, 'MOCK'), 0.5);
  assert.equal(effectiveRejectionRate(0.5, 'LOCAL'), 0.5);
  assert.equal(effectiveRejectionRate(0, 'MOCK'), 0);
  assert.equal(effectiveRejectionRate(0.5, 'PRODUCTION'), 0.01, 'en producción no se ajusta');
  assert.equal(effectiveRejectionRate(2, 'MOCK'), 0.01);
  assert.equal(effectiveRejectionRate(-1, 'MOCK'), 0.01);
  assert.equal(effectiveRejectionRate(Number.NaN, 'MOCK'), 0.01);
  assert.equal(isRejectionRateAdjustable('PRODUCTION'), false);
  assert.equal(isRejectionRateAdjustable('MOCK'), true);
  assert.equal(isRejectionRateAdjustable('LOCAL'), true);
});

// ---------- Vistas ----------

test('lector: activando, listo, leyendo, éxito y limpieza; el nombre del alumno no aparece', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async browser => {
    mock.timers.enable({ apis: ['setTimeout'] });
    useMockBackend();
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    await advance(0);
    assert.equal(status(view), 'Listo para leer');
    assert.equal(sensorState(view), 'ready');
    assert.match(text(view.root.findByType('h1')), /Lector Demo Aula 5\.° A/);
    assert.match(text(view.root), /Simulación: no se lee ninguna huella/);
    await type(view, 'student-code', MOCK_DEVICE_STUDENT_CODES.present);
    await submit(view);
    assert.equal(inputById(view, 'student-code').props.value, MOCK_DEVICE_STUDENT_CODES.present, 'conserva el código hasta confirmar el envío');
    assert.equal(status(view), 'Leyendo...');
    assert.equal(sensorState(view), 'reading');
    await act(async () => { mock.timers.tick(1800); });
    await advance(0);
    assert.match(status(view), /^Registrado · \d\d:\d\d$/);
    assert.equal(sensorState(view), 'success');
    assert.equal(text(view.root).includes('Ana Arias'), false, 'D6: sin nombre del alumno');
    await advance(5_000);
    assert.equal(status(view), 'Listo para leer');
    // El selector de tasa existe fuera de PRODUCCIÓN y arranca en 1 %.
    const select = view.root.findAll(node => node.type === 'select' && node.props.id === 'rejection-rate')[0];
    assert.equal(select.props.value, 0.01);
    assert.equal(appLogs(browser).length, 0, 'nada en la consola: ' + JSON.stringify(appLogs(browser)).slice(0, 300));
    await act(async () => { view.unmount(); });
  });
});

test('lector: mientras llega el primer latido muestra «Activando lector...»', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    deviceHttpClient.defaults.adapter = () => new Promise(() => {});
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    assert.equal(status(view), 'Consultando clase...');
    assert.equal(sensorState(view), 'activating');
    await act(async () => { view.unmount(); });
  });
});

test('lector: sin conexión muestra el aviso y se recupera', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    let down = true;
    const backend = createMockAdapter({ latencyMs: 0 });
    deviceHttpClient.defaults.adapter = async config => { if (down) throw networkFailure(config); return backend(config); };
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    await advance(0);
    assert.equal(sensorState(view), 'unavailable');
    assert.match(status(view), /No se pudo consultar la clase/);
    assert.match(text(view.root), /Sin conexión\. Se reintentará automáticamente\./);
    down = false;
    await advance(30_000);
    assert.equal(sensorState(view), 'unavailable', 'el latido no reconsulta la sesión');
    await click(view, 'Consultar clase');
    assert.equal(sensorState(view), 'ready');
    assert.doesNotMatch(text(view.root), /Se reintentará/);
    await act(async () => { view.unmount(); });
  });
});

test('pantalla completa: activar con un código válido lo guarda; uno revocado o con formato inválido no', async () => {
  await withBrowser({ token: 'jwt-ficticio' }, async browser => {
    useMockBackend();
    const view = await render(<VistaDispositivo />);
    await flush();
    const field = inputById(view, 'device-code');
    assert.equal(field.props.type, 'text', 'M1: no es type=password, para que no se ofrezca guardarlo');
    assert.match(field.props.className, /\[-webkit-text-security:disc\]/, 'enmascarado por CSS');
    assert.equal(field.props.name, undefined);
    assert.equal(field.props.autoComplete, 'off');
    assert.equal(field.props.autoCorrect, 'off');
    assert.equal(field.props.autoCapitalize, 'off');
    assert.equal(field.props.spellCheck, false);
    await act(async () => { view.root.findAll(node => node.props['aria-label'] === 'Mostrar código')[0].props.onClick(); });
    assert.doesNotMatch(inputById(view, 'device-code').props.className, /text-security/, 'opción mostrar: sin máscara');
    assert.equal(view.root.findByType('form').props.autoComplete, 'off');
    assert.equal(view.root.findAll(node => node.type === 'input' && node.props.type === 'password').length, 0);
    await type(view, 'device-code', 'corto');
    await submit(view);
    assert.match(text(view.root), /43 caracteres/);
    await type(view, 'device-code', REVOKED_TOKEN);
    await submit(view);
    await flush();
    assert.match(text(view.root), /no es válido o ya fue revocado/);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null, 'no se guarda antes de validar');
    assert.equal(deviceTokenStore.current(), null);
    await type(view, 'device-code', `  ${TOKEN}  `);
    await submit(view);
    await flush();
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN);
    assert.equal(sensorState(view), 'ready', 'ya muestra el lector con clase abierta');
    assert.equal(browser.storage.getItem('token'), 'jwt-ficticio');
    await act(async () => { view.unmount(); });
  });
});

test('activar: «Pegar» usa el portapapeles y muestra un aviso si falla', async () => {
  await withBrowser({}, async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let clipboard: () => Promise<string> = async () => `  ${TOKEN}\n`;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { readText: () => clipboard() } } });
    try {
      const view = await render(<VistaActivarDispositivo onActivated={() => {}} />);
      await click(view, 'Pegar');
      assert.equal(inputById(view, 'device-code').props.value, TOKEN);
      clipboard = async () => { throw new Error('denegado'); };
      await click(view, 'Pegar');
      assert.match(text(view.root), /No se pudo leer el portapapeles/);
      assert.equal(JSON.stringify(view.toJSON()).includes('denegado'), false);
      await act(async () => { view.unmount(); });
    } finally {
      if (saved) Object.defineProperty(globalThis, 'navigator', saved); else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });
});

test('pantalla completa: credencial revocada muestra «revocado», se borra y permite activar de nuevo', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: REVOKED_TOKEN, token: 'jwt-ficticio' }, async browser => {
    useMockBackend();
    const view = await render(<VistaDispositivo />);
    await flush();
    assert.match(text(view.root), /Este lector fue revocado/);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null);
    assert.equal(browser.storage.getItem('token'), 'jwt-ficticio');
    await click(view, 'Activar con un código nuevo');
    assert.match(text(view.root), /Activar lector de asistencia/);
    await act(async () => { view.unmount(); });
  });
});

test('olvidar el dispositivo: pide confirmación, borra solo la credencial del lector y vuelve a activar', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN, token: 'jwt-ficticio', role: 'ADMINISTRADOR' }, async browser => {
    useMockBackend();
    const view = await render(<VistaDispositivo />);
    await flush();
    await click(view, 'Olvidar este dispositivo');
    assert.match(text(view.root), /¿Olvidar este dispositivo\?/);
    await click(view, 'Cancelar');
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN, 'cancelar no borra');
    await click(view, 'Olvidar este dispositivo');
    await click(view, 'Sí, olvidar');
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null);
    assert.equal(browser.storage.getItem('token'), 'jwt-ficticio');
    assert.equal(browser.storage.getItem('role'), 'ADMINISTRADOR');
    assert.match(text(view.root), /Activar lector de asistencia/);
    await act(async () => { view.unmount(); });
  });
});

test('el cierre de sesión de usuario no borra la credencial del lector', async () => {
  await withAuth({ stored: { token: jwt('ADMINISTRADOR'), role: 'ADMINISTRADOR' }, extraStorage: { [DEVICE_TOKEN_STORAGE_KEY]: TOKEN } }, async harness => {
    await act(async () => { harness.session().logout(); });
    await harness.settle();
    assert.equal(harness.storage.getItem('token'), null);
    assert.equal(harness.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN);
  });
});

// ---------- Barreras, rutas y configuración ----------

test('las barreras de contraseña y política no afectan a /dispositivo, pero siguen activas en los portales', async () => {
  assert.equal(DEVICE_ROUTE, '/dispositivo');
  assert.equal(isDeviceRoute('/dispositivo'), true);
  assert.equal(isDeviceRoute('/dispositivo/otra'), true);
  assert.equal(isDeviceRoute('/dispositivos'), false);
  assert.equal(isDeviceRoute('/administrador/dispositivos'), false);
  assert.equal(isDeviceRoute(null), false);
  const session = {
    token: 'jwt-ficticio', role: 'DOCENTE', status: 'authenticated', sessionValid: true, passwordChangeRequired: true, usagePolicyPending: { version: 'v1' }, usagePolicyChecking: true,
    login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
  } as unknown as React.ContextType<typeof AuthContext>;
  const navigations: string[] = [];
  const spyRouter: AppRouterInstance = { ...router, replace: href => { navigations.push(href); } };
  const mountAt = (pathname: string, value: typeof session) => render(
    <AppRouterContext.Provider value={spyRouter}><PathnameContext.Provider value={pathname}><AuthContext.Provider value={value}>
      <PasswordChangeGate><UsagePolicyGate><p>contenido</p></UsagePolicyGate></PasswordChangeGate>
    </AuthContext.Provider></PathnameContext.Provider></AppRouterContext.Provider>,
  );
  const device = await mountAt('/dispositivo', session);
  assert.equal(text(device.root), 'contenido');
  assert.deepEqual(navigations, []);
  await act(async () => { device.unmount(); });
  const portal = await mountAt('/docente', session);
  assert.notEqual(text(portal.root), 'contenido', 'en un portal la barrera sigue activa');
  assert.deepEqual(navigations, ['/cambiar-contrasena']);
  await act(async () => { portal.unmount(); });
  navigations.length = 0;
  const policyOnly = { ...session, passwordChangeRequired: false } as typeof session;
  const policyDevice = await mountAt('/dispositivo', policyOnly);
  assert.equal(text(policyDevice.root), 'contenido', 'con la política pendiente tampoco redirige');
  assert.deepEqual(navigations, []);
  await act(async () => { policyDevice.unmount(); });
  const policyPortal = await mountAt('/docente', policyOnly);
  assert.notEqual(text(policyPortal.root), 'contenido');
  assert.deepEqual(navigations, ['/politica-de-uso']);
  await act(async () => { policyPortal.unmount(); });
});

test('las vistas del lector no importan servicios ni httpClient (R2), ni usan colores sueltos (R7) ni comparan roles', () => {
  const dir = path.join(ROOT, 'feature/dispositivo/vistas');
  const files = fs.readdirSync(dir);
  assert.ok(files.length >= 5);
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(source, /httpClient|@\/services|@\/types\/.*Api|localStorage/, file);
    assert.doesNotMatch(source, /(bg|text|border)-\[#/, file);
    assert.doesNotMatch(source, /role === '/, file);
  }
});

test('next.config.mjs fija las cabeceras de seguridad solo para /dispositivo (D7)', async () => {
  const config = (await import('../next.config.mjs')).default as { headers: () => Promise<Array<{ source: string; headers: Array<{ key: string; value: string }> }>> };
  const rules = await config.headers();
  assert.equal(rules.length, 1);
  assert.match(rules[0].source, /^\/dispositivo/);
  const byKey = Object.fromEntries(rules[0].headers.map(header => [header.key, header.value]));
  assert.deepEqual(byKey, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=()' });
});

test('permisos: las tres rutas del dispositivo son de dispositivo, sin roles de usuario, y el mock no las abre a ningún rol', () => {
  const matriz = cargarMatriz();
  for (const ruta of ['/api/v1/devices/heartbeat', '/api/v1/devices/attendance/session', '/api/v1/devices/attendance/captures']) {
    const entrada = matriz.endpoints.find(e => e.metodo === 'POST' && e.ruta === ruta);
    assert.ok(entrada, ruta);
    assert.equal(entrada.dispositivo, true);
    assert.deepEqual(entrada.roles, []);
    const mockRoute = MOCK_ROUTES.find(r => r.method === 'POST' && `/api${r.pattern}` === ruta);
    assert.ok(mockRoute, `falta el mock de ${ruta}`);
    assert.equal(mockRoute.roles, undefined);
  }
});

// ---------- Correcciones de revisión (B1, B4, D10, foco, accesibilidad) ----------

test('B1: un 401 con una credencial obsoleta no borra la que guardó otra pestaña (latido y captura)', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async browser => {
    assert.equal(deviceTokenStore.clearIfMatches(mockDeviceToken(7)), false, 'otro valor guardado: no se borra');
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN);
    assert.equal(deviceTokenStore.clearIfMatches(TOKEN), true);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null);
    assert.equal(deviceTokenStore.clearIfMatches(TOKEN), true, 'ya vacío: nada que proteger');
    // Latido: la petición sale con la credencial A; mientras responde 401, otra pestaña guarda la B.
    mock.timers.enable({ apis: ['setTimeout'] });
    deviceTokenStore.set(REVOKED_TOKEN);
    const sent: string[] = [];
    deviceHttpClient.defaults.adapter = async config => {
      const token = record(config).headers['x-device-token'];
      sent.push(token);
      if (token === REVOKED_TOKEN) { browser.storage.setItem(DEVICE_TOKEN_STORAGE_KEY, TOKEN); throw httpFailure(config, 401, {}); }
      return response(config, { name: 'Lector Demo' });
    };
    let revoked = 0;
    const { out, renderer } = await mountHeartbeat(() => { revoked += 1; });
    await advance(0);
    await advance(0);
    assert.equal(revoked, 0, 'no se revoca');
    assert.deepEqual(sent, [REVOKED_TOKEN, TOKEN], 'reintenta enseguida con la credencial nueva');
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN);
    assert.equal(out.current?.phase, 'online');
    await act(async () => { renderer.unmount(); });
    // Captura: mismo caso.
    deviceTokenStore.set(REVOKED_TOKEN);
    let sessionCalls = 0;
    deviceHttpClient.defaults.adapter = async config => {
      if (++sessionCalls === 1) return response(config, MOCK_DEVICE_OPEN_SESSION);
      browser.storage.setItem(DEVICE_TOKEN_STORAGE_KEY, TOKEN); throw httpFailure(config, 401, {});
    };
    const capturing: { current?: UseDeviceCapture } = {};
    let capturedRevoked = 0;
    const view = await render(<CaptureProbe out={capturing} rejectionRate={0} onRevoked={() => { capturedRevoked += 1; }} random={() => 0.5} />);
    let pending!: Promise<unknown>;
    await act(async () => { pending = capturing.current!.capture('C26000057'); });
    await act(async () => { mock.timers.tick(1300); });
    await act(async () => { await pending; });
    assert.equal(capturedRevoked, 0);
    assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), TOKEN);
    assert.equal(capturing.current!.sessionPhase, 'error');
    await act(async () => { view.unmount(); });
  });
});

test('lector: foco en el campo del código al estar disponible, aviso del portapapeles y un solo anuncio de «Sin conexión»', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    const focused: string[] = [];
    deviceHttpClient.defaults.adapter = async config => {
      if (config.url?.endsWith('/session')) return response(config, MOCK_DEVICE_OPEN_SESSION);
      throw networkFailure(config);
    };
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} showClipboardNotice />, {
        createNodeMock: node => ({ focus: () => { focused.push(String((node.props as { id?: string }).id)); } }),
      });
    });
    await flush();
    assert.ok(focused.includes('student-code'), 'enfoca #student-code');
    assert.match(text(renderer.root), /Borra el código del portapapeles si lo copiaste\./);
    assert.equal(sensorState(renderer), 'offline');
    const announcing = renderer.root.findAll(node => typeof node.type === 'string' && (node.props.role === 'status' || node.props['aria-live']) && /Sin conexión/.test(text(node)));
    assert.equal(announcing.length, 1, 'solo la región del sensor anuncia «Sin conexión»');
    await act(async () => { renderer.unmount(); });
    const plain = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    assert.doesNotMatch(text(plain.root), /portapapeles/);
    await act(async () => { plain.unmount(); });
  });
});

test('lector: no se vacía el campo si ya hay una lectura en curso', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    useMockBackend();
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    await advance(0);
    await type(view, 'student-code', MOCK_DEVICE_STUDENT_CODES.present);
    await submit(view);
    assert.equal(sensorState(view), 'reading');
    await type(view, 'student-code', MOCK_DEVICE_STUDENT_CODES.late);
    await submit(view);
    assert.equal(inputById(view, 'student-code').props.value, MOCK_DEVICE_STUDENT_CODES.late, 'conserva lo escrito');
    await act(async () => { view.unmount(); });
  });
});

test('revocado: h1 sin rol, enfocado, y el aviso en una región role=alert aparte', async () => {
  const focused: string[] = [];
  let renderer!: ReactTestRenderer;
  const { default: Revocado } = await import('../feature/dispositivo/vistas/vistaDispositivoRevocado');
  await act(async () => {
    renderer = create(<Revocado onRestart={() => {}} />, { createNodeMock: node => ({ focus: () => { focused.push(String((node.props as { id?: string }).id)); } }) });
  });
  const heading = renderer.root.findByType('h1');
  assert.equal(heading.props.role, undefined);
  assert.equal(heading.props.tabIndex, -1);
  assert.deepEqual(focused, ['device-revoked-title']);
  const alerts = renderer.root.findAll(node => node.props.role === 'alert');
  assert.equal(alerts.length, 1);
  assert.notEqual(alerts[0].type, 'h1');
  assert.match(text(alerts[0]), /Pide a la Dirección/);
  await act(async () => { renderer.unmount(); });
});

test('Wake Lock: no pide dos bloqueos a la vez y libera al desmontar', async () => {
  await withBrowser({}, async browser => {
    const { useDeviceWakeLock } = await import('../src/hooks/useDeviceWakeLock');
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let requests = 0;
    let released = 0;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { wakeLock: { request: async () => { requests += 1; await Promise.resolve(); return { release: async () => { released += 1; } }; } } } });
    try {
      function Probe() { useDeviceWakeLock(true); return null; }
      const view = await render(<Probe />);
      await act(async () => { browser.setVisibility('visible'); browser.setVisibility('visible'); });
      await flush();
      assert.equal(requests, 1);
      await act(async () => { view.unmount(); });
      assert.equal(released, 1);
      const none = Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
      assert.ok(none);
      const unsupported = await render(<Probe />);
      await act(async () => { unsupported.unmount(); });
    } finally {
      if (saved) Object.defineProperty(globalThis, 'navigator', saved); else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });
});

// ---------- FRONT #230: sesión vigente del dispositivo ----------

const capturesOnly = (calls: Recorded[]) => calls.filter(call => call.url.endsWith('/captures'));
const sessionsOnly = (calls: Recorded[]) => calls.filter(call => call.url.endsWith('/session'));
async function readCode(out: { current?: UseDeviceCapture }, code: string = MOCK_DEVICE_STUDENT_CODES.present) {
  let pending!: Promise<unknown>;
  await act(async () => { pending = out.current!.capture(code); });
  await advance(1800);
  await act(async () => { await pending; });
}

test('sesión: POST sin cuerpo, solo token del dispositivo, y horario de Lima', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN, token: 'jwt-ficticio' }, async () => {
    const calls = useMockBackend();
    const session = await deviceAttendanceService.session();
    assert.deepEqual(session, MOCK_DEVICE_OPEN_SESSION);
    assert.equal(calls[0].url, '/v1/devices/attendance/session');
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].body, undefined);
    assert.equal(calls[0].headers['x-device-token'], TOKEN);
    assert.equal(calls[0].headers.authorization, undefined);
    assert.equal(calls[0].headers['idempotency-key'], undefined);
    assert.equal(calls[0].withCredentials, false);
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    assert.match(text(view.root), /Matemática/);
    assert.match(text(view.root), /08:00 – 09:30 \(hora de Lima\)/);
    assert.equal(view.root.findAllByType('button').find(node => text(node) === 'Registrar')!.props.disabled, false);
    await act(async () => { view.unmount(); });
  });
});

test('sesión cerrada: bloquea captura y solo consulta otra vez manualmente', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const store = createMockStore();
    setMockDeviceSession(store, { open: false });
    const calls = useMockBackend(store);
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    assert.equal(status(view), 'No hay clase abierta');
    assert.equal(inputById(view, 'student-code').props.disabled, true);
    assert.equal(view.root.findAllByType('button').find(node => text(node) === 'Registrar')!.props.disabled, true);
    await submit(view);
    await advance(90_000);
    assert.equal(sessionsOnly(calls).length, 1, 'los latidos no consultan la sesión');
    assert.equal(capturesOnly(calls).length, 0);
    setMockDeviceSession(store, MOCK_DEVICE_OPEN_SESSION);
    await click(view, 'Consultar clase');
    assert.equal(sessionsOnly(calls).length, 2);
    assert.equal(status(view), 'Listo para leer');
    await act(async () => { view.unmount(); });
  });
});

test('captura: doble toque durante lectura, revalidación y envío produce una sola captura', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const calls: Recorded[] = [];
    let resolveSession!: (value: AxiosResponse) => void;
    let resolveCapture!: (value: AxiosResponse) => void;
    let sessionConfig!: InternalAxiosRequestConfig;
    let captureConfig!: InternalAxiosRequestConfig;
    deviceHttpClient.defaults.adapter = async config => {
      calls.push(record(config));
      if (config.url?.endsWith('/session')) {
        if (sessionsOnly(calls).length === 1) return response(config, { ...MOCK_DEVICE_OPEN_SESSION, scheduleId: 731 });
        sessionConfig = config;
        return new Promise(resolve => { resolveSession = resolve; });
      }
      captureConfig = config;
      return new Promise(resolve => { resolveCapture = resolve; });
    };
    const out: { current?: UseDeviceCapture } = {};
    let clock = 5000;
    const renderer = await render(<CaptureProbe out={out} rejectionRate={0} onRevoked={() => assert.fail('no')} random={() => 0.5} now={() => clock} />);
    let first!: Promise<unknown>;
    await act(async () => {
      first = out.current!.capture(MOCK_DEVICE_STUDENT_CODES.present);
      void out.current!.capture(MOCK_DEVICE_STUDENT_CODES.present);
    });
    assert.equal(out.current!.phase, 'reading');
    clock += 1300;
    await advance(1300);
    await act(async () => { void out.current!.capture(MOCK_DEVICE_STUDENT_CODES.late); void out.current!.refreshSession(); });
    assert.equal(sessionsOnly(calls).length, 2, 'una inicial y una revalidación');
    await act(async () => { resolveSession(response(sessionConfig, { ...MOCK_DEVICE_OPEN_SESSION, scheduleId: 731 })); });
    await act(async () => { void out.current!.capture(MOCK_DEVICE_STUDENT_CODES.late); });
    assert.equal(capturesOnly(calls).length, 1);
    assert.deepEqual(capturesOnly(calls)[0].body, { scheduleId: 731, studentCode: MOCK_DEVICE_STUDENT_CODES.present, result: 'SUCCESS', latencyMs: 1300 });
    await act(async () => { resolveCapture(response(captureConfig, { result: 'SUCCESS', status: 'PRESENTE', recordedAt: '2026-12-10T13:05:00Z', attendanceId: 1 })); await first; });
    assert.equal(out.current!.view!.title, 'Registrado · 08:05');
    await advance(4000);
    assert.equal(out.current!.phase, 'idle');
    await act(async () => { renderer.unmount(); });
  });
});

test('cambio de sesión: actualiza curso y horario, conserva código y exige otro Registrar', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    let current = MOCK_DEVICE_OPEN_SESSION;
    const calls: Recorded[] = [];
    deviceHttpClient.defaults.adapter = async config => {
      calls.push(record(config));
      if (config.url?.endsWith('/session')) return response(config, current);
      if (config.url?.endsWith('/heartbeat')) return response(config, { name: 'Lector Demo' });
      return response(config, { result: 'SUCCESS', status: 'PRESENTE', attendanceId: 2, recordedAt: '2026-12-10T15:05:00Z' });
    };
    const view = await render(<VistaLectorDispositivo onRevoked={() => {}} onForget={() => {}} />);
    await type(view, 'student-code', MOCK_DEVICE_STUDENT_CODES.present);
    current = { ...MOCK_DEVICE_OPEN_SESSION, scheduleId: 742, courseName: 'Comunicación', startsAt: '2026-12-10T15:00:00Z', endsAt: '2026-12-10T16:30:00Z' };
    await submit(view);
    await submit(view);
    await advance(1800);
    assert.equal(capturesOnly(calls).length, 0);
    assert.match(text(view.root), /Comunicación/);
    assert.match(text(view.root), /10:00 – 11:30/);
    assert.match(text(view.root), /La clase cambió.*pulsa Registrar de nuevo/);
    assert.equal(inputById(view, 'student-code').props.value, MOCK_DEVICE_STUDENT_CODES.present);
    await advance(60_000);
    assert.equal(sessionsOnly(calls).length, 2, 'sin revalidación automática');
    await submit(view);
    await advance(1800);
    assert.equal(capturesOnly(calls).length, 1);
    assert.equal((capturesOnly(calls)[0].body as { scheduleId: number }).scheduleId, 742);
    assert.equal(inputById(view, 'student-code').props.value, '');
    await act(async () => { view.unmount(); });
  });
});

for (const closure of ['revalidación', 'captura 409'] as const) {
  test(`clase cierra entre consulta y captura: ${closure}, bloquea sin duplicar envío`, async () => {
    await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      const store = createMockStore();
      const calls = useMockBackend(store);
      const out: { current?: UseDeviceCapture } = {};
      const renderer = await render(<CaptureProbe out={out} rejectionRate={0} onRevoked={() => assert.fail('no')} random={() => 0.5} />);
      if (closure === 'revalidación') setMockDeviceSession(store, { open: false });
      await readCode(out, closure === 'captura 409' ? MOCK_DEVICE_STUDENT_CODES.closed : MOCK_DEVICE_STUDENT_CODES.present);
      assert.equal(out.current!.sessionPhase, 'closed');
      assert.equal(out.current!.sessionMessage, 'No hay clase abierta');
      assert.equal(out.current!.available, false);
      const before = calls.length;
      await readCode(out);
      await advance(60_000);
      assert.equal(calls.length, before);
      assert.equal(capturesOnly(calls).length, closure === 'captura 409' ? 1 : 0);
      await act(async () => { renderer.unmount(); });
    });
  });
}

for (const stage of ['inicial', 'revalidación', 'captura'] as const) {
  for (const statusCode of [401, 429] as const) {
    test(`sesión ${stage}: ${statusCode} bloquea captura y no reintenta`, async () => {
      await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN, token: 'jwt-ficticio' }, async browser => {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date('2026-12-10T13:00:00Z') });
        const calls: Recorded[] = [];
        let fail = true;
        let revoked = 0;
        deviceHttpClient.defaults.adapter = async config => {
          calls.push(record(config));
          const shouldFail = stage === 'inicial' || (stage === 'revalidación' ? sessionsOnly(calls).length > 1 : config.url?.endsWith('/captures'));
          if (fail && shouldFail) {
            const error = httpFailure(config, statusCode, { message: 'PRIVATE DETAIL' });
            error.response!.headers['retry-after'] = '3';
            throw error;
          }
          return response(config, MOCK_DEVICE_OPEN_SESSION);
        };
        const out: { current?: UseDeviceCapture } = {};
        const renderer = await render(<CaptureProbe out={out} rejectionRate={0} onRevoked={() => { revoked += 1; }} random={() => 0.5} />);
        if (stage !== 'inicial') await readCode(out);
        assert.equal(out.current!.available, false);
        assert.equal(out.current!.sessionPhase, 'error');
        assert.doesNotMatch(out.current!.sessionMessage, /PRIVATE/);
        assert.equal(browser.storage.getItem('token'), 'jwt-ficticio');
        const count = calls.length;
        await act(async () => { await out.current!.capture(MOCK_DEVICE_STUDENT_CODES.present); });
        if (statusCode === 401) {
          assert.equal(revoked, 1);
          assert.equal(browser.storage.getItem(DEVICE_TOKEN_STORAGE_KEY), null);
          await advance(60_000);
          assert.equal(calls.length, count);
        } else {
          assert.equal(revoked, 0);
          assert.equal(out.current!.retrySeconds, 3);
          await act(async () => { await out.current!.refreshSession(); });
          assert.equal(calls.length, count, 'respeta el cooldown incluso invocando el hook');
          await advance(2999);
          await act(async () => { await out.current!.refreshSession(); });
          assert.equal(calls.length, count);
          await advance(1);
          assert.equal(out.current!.retrySeconds, 0);
          assert.equal(calls.length, count, 'fin de espera no consulta');
          fail = false;
          await act(async () => { await out.current!.refreshSession(); });
          assert.equal(out.current!.available, true);
        }
        await act(async () => { renderer.unmount(); });
      });
    });
  }
}

test('Retry-After: segundos, fecha HTTP, fecha pasada y cabeceras ausentes o inválidas', () => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const now = Date.parse('2026-12-10T13:00:00Z');
  for (const [value, delay] of [['42', 42_000], ['Thu, 10 Dec 2026 13:01:00 GMT', 60_000], ['Thu, 10 Dec 2026 12:00:00 GMT', 0], ['invalid', 60_000], [undefined, 60_000]] as const) {
    const error = httpFailure(config, 429);
    if (value !== undefined) error.response!.headers['retry-after'] = value;
    assert.equal(deviceRetryAfterMs(error, now), delay);
    assert.equal(deviceErrorKind(error), 'rateLimited');
  }
});

test('error de sesión de red o respuesta inválida: bloquea y requiere consulta manual', async () => {
  for (const data of [null, { open: true, scheduleId: -1 }, { ...MOCK_DEVICE_OPEN_SESSION, startsAt: 'invalid' }, 'network']) {
    await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      let count = 0;
      deviceHttpClient.defaults.adapter = async config => { count += 1; if (data === 'network') throw networkFailure(config); return response(config, data); };
      const out: { current?: UseDeviceCapture } = {};
      const renderer = await render(<CaptureProbe out={out} rejectionRate={0} onRevoked={() => assert.fail('no')} />);
      assert.equal(out.current!.available, false);
      assert.equal(out.current!.sessionPhase, 'error');
      await readCode(out);
      await advance(60_000);
      assert.equal(count, 1);
      await act(async () => { renderer.unmount(); });
    });
  }
});

test('lectura simulada: FAILURE, duplicado, otra sección y red conservan sus mensajes', async () => {
  await withBrowser({ [DEVICE_TOKEN_STORAGE_KEY]: TOKEN }, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const calls = useMockBackend();
    const out: { current?: UseDeviceCapture } = {};
    const renderer = await render(<CaptureProbe out={out} rejectionRate={1} onRevoked={() => assert.fail('no')} random={() => 0.5} />);
    await readCode(out);
    assert.equal(out.current!.view!.title, 'No reconocido, intente de nuevo');
    assert.equal((capturesOnly(calls)[0].body as { result: string }).result, 'FAILURE');
    await readCode(out, MOCK_DEVICE_STUDENT_CODES.duplicate);
    assert.equal(out.current!.view!.title, 'Ya estaba registrado');
    await readCode(out, MOCK_DEVICE_STUDENT_CODES.otherSection);
    assert.equal(out.current!.view!.title, 'Código no reconocido en esta aula');
    const before = calls.length;
    await act(async () => { await out.current!.capture('   '); });
    assert.equal(out.current!.view!.title, 'Revise el código del alumno');
    assert.equal(calls.length, before);
    await act(async () => { renderer.unmount(); });
  });
});
