import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import axios, { AxiosError, AxiosHeaders, isAxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { useWithdrawalRecordDownload } from '../src/hooks/useWithdrawalRecordDownload';
import { pdfFileNameFromDisposition, withJsonErrorBody } from '../src/lib/pdfDownload';
import {
  withdrawalRecordErrorMessage, withdrawalRecordRequiresReload, withdrawalRecordService, WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE,
} from '../src/services/admin/withdrawalRecordService';
import { guardianReportFileName, withJsonErrorBody as reexportedJsonErrorBody } from '../src/services/padres/guardianReportService';
import WithdrawalRecordButton from '../feature/admin/vistas/(academico)/alumnos/components/WithdrawalRecordButton';

// Expediente PDF de retiro o traslado (FRONT #203): servicio, hook, botón y simulación. Datos ficticios, sin red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SERVER_TEXT = 'texto interno del servidor que nunca se muestra';
const TRACE = 'trace-0000-secreto';
const PATH = (s: number, e: number) => `/v1/management/students/${s}/enrollments/${e}/withdrawal-record.pdf`;
const pdfBlob = () => new Blob(['%PDF-1.4 expediente'], { type: 'application/pdf' });
const errorBlob = (code?: string) => new Blob([JSON.stringify({ error: 'Error', message: SERVER_TEXT, traceId: TRACE, ...(code ? { code } : {}) })], { type: 'application/json' });
const PDF_HEADERS = { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="expediente-retiro-C26000059-9101.pdf"' };

type Reply = { status: number; data: unknown; headers?: Record<string, string> } | 'network';
type Call = { url: string; accept: string | null; responseType?: string; signal?: AbortSignal };

/** Sustituye el adaptador de httpClient: registra las llamadas y responde con `route`. */
async function withApi(route: (call: Call) => Reply | Promise<Reply>, run: (calls: Call[]) => Promise<void>) {
  const original = httpClient.defaults.adapter;
  const calls: Call[] = [];
  httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const call: Call = { url: String(config.url), accept: (config.headers?.Accept as string | undefined) ?? null, responseType: config.responseType, signal: config.signal as AbortSignal | undefined };
    calls.push(call);
    const reply = await route(call);
    if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = { status: reply.status, data: reply.data, config, statusText: '', headers: new AxiosHeaders(reply.headers ?? {}) } as AxiosResponse;
    if (reply.status >= 400) throw new AxiosError('failed', 'ERR_BAD_REQUEST', config, undefined, response);
    return response;
  };
  try { await run(calls); } finally { httpClient.defaults.adapter = original; }
}

function stubDownload() {
  const events: string[] = [];
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const { createObjectURL, revokeObjectURL } = URL;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => { const link = { href: '', download: '', style: {}, click: () => { events.push(`click:${link.download}`); }, remove: () => {} }; return link; },
      body: { appendChild: () => {} },
    },
  });
  URL.createObjectURL = () => 'blob:expediente';
  URL.revokeObjectURL = () => {};
  return { events, restore: () => {
    if (saved) Object.defineProperty(globalThis, 'document', saved); else Reflect.deleteProperty(globalThis, 'document');
    URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL;
  } };
}

const text = (n: ReactTestInstance): string => n.children.map(c => (typeof c === 'string' ? c : text(c))).join('');
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
const errorOf = async (p: Promise<unknown>): Promise<unknown> => { try { await p; } catch (e) { return e; } throw new Error('se esperaba un error'); };

// ── Servicio ────────────────────────────────────────────────────────────────

test('servicio: 200 válido pide el PDF con blob y Accept y toma el nombre de Content-Disposition', async () => {
  await withApi(() => ({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }), async calls => {
    const pdf = await withdrawalRecordService.download(59, 9101);
    assert.equal(pdf.fileName, 'expediente-retiro-C26000059-9101.pdf');
    assert.equal(pdf.blob.size > 0, true);
    assert.deepEqual(calls.map(c => [c.url, c.accept, c.responseType]), [[PATH(59, 9101), 'application/pdf', 'blob']]);
  });
});

test('servicio: sin Content-Disposition usa el respaldo sin datos personales', async () => {
  await withApi(() => ({ status: 200, data: pdfBlob(), headers: { 'content-type': 'application/pdf' } }), async () => {
    assert.equal((await withdrawalRecordService.download(59, 9101)).fileName, 'expediente-retiro-9101.pdf');
  });
});

test('servicio: respuesta que no es PDF, blob vacío o estado distinto de 200 lanzan', async () => {
  const bad: Reply[] = [
    { status: 200, data: new Blob(['x'], { type: 'text/html' }), headers: { 'content-type': 'text/html' } },
    { status: 200, data: new Blob([], { type: 'application/pdf' }), headers: PDF_HEADERS },
    { status: 200, data: 'no es blob', headers: PDF_HEADERS },
    { status: 204, data: pdfBlob(), headers: PDF_HEADERS },
  ];
  for (const reply of bad) {
    await withApi(() => reply, async () => {
      const error = await errorOf(withdrawalRecordService.download(59, 9101));
      assert.equal((error as Error).name, 'GuardianContractError');
      assert.equal(withdrawalRecordErrorMessage(error), 'No se pudo generar el expediente. Intenta nuevamente.');
    });
  }
});

test('servicio: los errores JSON llegan como Blob y se traducen a textos fijos sin servidor ni traceId', async () => {
  const cases: [number, string | undefined, string, boolean][] = [
    [409, 'WITHDRAWAL_RECORD_UNAVAILABLE', WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE, true],
    [409, 'REPORT_NOT_PUBLISHED', WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE, true],
    [404, 'ENROLLMENT_NOT_FOUND', WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE, true],
    [404, 'STUDENT_NOT_FOUND', WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE, true],
    [404, 'REPORT_NOT_FOUND', WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE, true],
    [400, 'VALIDATION_ERROR', 'No se pudo generar el expediente. Intenta nuevamente.', false],
    [403, undefined, 'No tienes permiso para esta acción.', false],
    [401, undefined, 'Tu sesión expiró. Vuelve a iniciar sesión.', false],
    [500, 'INTERNAL_ERROR', 'No se pudo generar el expediente. Intenta nuevamente.', false],
    // Un código con otro estado HTTP no cuenta.
    [500, 'WITHDRAWAL_RECORD_UNAVAILABLE', 'No se pudo generar el expediente. Intenta nuevamente.', false],
    [404, undefined, 'No se pudo generar el expediente. Intenta nuevamente.', false],
  ];
  for (const [status, code, message, reload] of cases) {
    await withApi(() => ({ status, data: errorBlob(code) }), async () => {
      const error = await errorOf(withdrawalRecordService.download(59, 9101));
      const shown = withdrawalRecordErrorMessage(error);
      assert.equal(shown, message, `${status} ${code}`);
      assert.doesNotMatch(shown, new RegExp(`${SERVER_TEXT}|${TRACE}`));
      assert.equal(withdrawalRecordRequiresReload(error), reload, `${status} ${code} recarga`);
    });
  }
});

test('servicio: sin respuesta del servidor muestra el aviso de conexión', async () => {
  await withApi(() => 'network', async () => {
    assert.equal(withdrawalRecordErrorMessage(await errorOf(withdrawalRecordService.download(59, 9101))), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  });
  assert.equal(withdrawalRecordErrorMessage(new Error('x')), 'No se pudo generar el expediente. Intenta nuevamente.');
});

test('servicio: ids que no son enteros positivos lanzan sin llamar al backend', async () => {
  await withApi(() => ({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }), async calls => {
    for (const [s, e] of [[0, 1], [-1, 1], [1.5, 1], [Number.NaN, 1], [1, 0], [1, -3], [1, 2.2], [1, Number.POSITIVE_INFINITY], [2 ** 60, 1]]) {
      await assert.rejects(withdrawalRecordService.download(s, e), Error, `${s}/${e}`);
    }
    assert.equal(calls.length, 0);
  });
});

test('nombre del PDF: se sanea (rutas, caracteres raros, extensión) y cae al respaldo', () => {
  const fb = 'expediente-retiro-7.pdf';
  assert.equal(pdfFileNameFromDisposition('attachment; filename="expediente-retiro-C26000059-9101.pdf"', fb), 'expediente-retiro-C26000059-9101.pdf');
  assert.equal(pdfFileNameFromDisposition('attachment; filename="../../etc/passwd"', fb), fb);
  assert.equal(pdfFileNameFromDisposition('attachment; filename="..\\evil<script>.pdf"', fb), 'evilscript.pdf');
  assert.equal(pdfFileNameFromDisposition('attachment; filename="C:\\Users\\x\\exp ñ.pdf"', fb), 'exp.pdf');
  assert.equal(pdfFileNameFromDisposition("attachment; filename*=UTF-8''expediente%2Fretiro-1.pdf", fb), 'retiro-1.pdf');
  assert.equal(pdfFileNameFromDisposition('attachment; filename="sin-extension"', fb), fb);
  assert.equal(pdfFileNameFromDisposition(`attachment; filename="${'a'.repeat(130)}.pdf"`, fb), fb);
  assert.equal(pdfFileNameFromDisposition(undefined, fb), fb);
  assert.equal(pdfFileNameFromDisposition(['x'], fb), fb);
});

test('D3: guardianReportService reexporta las utilidades compartidas con el mismo comportamiento', () => {
  assert.equal(guardianReportFileName, pdfFileNameFromDisposition);
  assert.equal(reexportedJsonErrorBody, withJsonErrorBody);
});

// ── Hook y botón ────────────────────────────────────────────────────────────

type Role = 'ADMINISTRADOR' | 'DIRECTIVO' | 'DOCENTE' | 'APODERADO' | 'ESTUDIANTE';
const ROLES: Role[] = ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'];
const authOf = (role: Role) => ({ token: 'synthetic', role, status: 'authenticated', sessionValid: true, login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true }) as React.ContextType<typeof AuthContext>;

async function mount(element: React.ReactElement, role: Role, run: (renderer: ReactTestRenderer) => Promise<void>) {
  const download = stubDownload();
  const originalError = console.error;
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<AuthContext.Provider value={authOf(role)}>{element}</AuthContext.Provider>); });
    await run(renderer);
  } finally {
    console.error = originalError;
    if (renderer) await act(async () => { renderer.unmount(); });
    download.restore();
  }
  return download.events;
}

type HookValue = ReturnType<typeof useWithdrawalRecordDownload>;
function Probe({ studentId, onValue }: { studentId: number; onValue: (value: HookValue) => void }) {
  const value = useWithdrawalRecordDownload(studentId);
  React.useLayoutEffect(() => { onValue(value); });
  return null;
}

test('hook: un doble clic hace una sola petición y entrega el archivo', async () => {
  const gate = deferred<Reply>();
  const out: { current?: HookValue } = {};
  await withApi(() => gate.promise, async calls => {
    const events = await mount(<Probe studentId={59} onValue={v => { out.current = v; }} />, 'ADMINISTRADOR', async () => {
      await act(async () => { void out.current!.download(9101); void out.current!.download(9101); void out.current!.download(9101); });
      assert.equal(calls.length, 1);
      assert.equal(out.current!.isDownloading(9101), true);
      await act(async () => { gate.resolve({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }); });
      await flush();
      assert.equal(out.current!.busy, false);
      assert.equal(out.current!.errorOf(9101), null);
    });
    assert.deepEqual(events, ['click:expediente-retiro-C26000059-9101.pdf']);
    assert.equal(calls.length, 1);
  });
});

test('hook: el error es de su matrícula y un nuevo intento lo limpia', async () => {
  const out: { current?: HookValue } = {};
  let failing = true;
  await withApi(() => (failing ? { status: 409, data: errorBlob('WITHDRAWAL_RECORD_UNAVAILABLE') } : { status: 200, data: pdfBlob(), headers: PDF_HEADERS }), async calls => {
    await mount(<Probe studentId={59} onValue={v => { out.current = v; }} />, 'ADMINISTRADOR', async () => {
      await act(async () => { await out.current!.download(9101); });
      assert.equal(out.current!.errorOf(9101), WITHDRAWAL_RECORD_UNAVAILABLE_MESSAGE);
      assert.equal(out.current!.errorOf(9102), null);
      failing = false;
      await act(async () => { await out.current!.download(9101); });
      assert.equal(out.current!.errorOf(9101), null);
      assert.equal(calls.length, 2);
    });
  });
});

test('hook: al desmontar se cancela la petición y no se descarga ni se muestra error', async () => {
  const out: { current?: HookValue } = {};
  const gate = deferred<Reply>();
  await withApi(() => gate.promise, async calls => {
    const download = stubDownload();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<AuthContext.Provider value={authOf('ADMINISTRADOR')}><Probe studentId={59} onValue={v => { out.current = v; }} /></AuthContext.Provider>); });
    await act(async () => { void out.current!.download(9101); });
    assert.equal(calls[0].signal?.aborted, false);
    await act(async () => { renderer.unmount(); });
    assert.equal(calls[0].signal?.aborted, true);
    await act(async () => { gate.resolve({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }); });
    await flush();
    assert.deepEqual(download.events, []);
    download.restore();
  });
});

test('hook: un abort de la petición no muestra error', async () => {
  const out: { current?: HookValue } = {};
  await withApi(() => 'network', async () => {
    const download = stubDownload();
    let renderer!: ReactTestRenderer;
    const gate = deferred<Reply>();
    httpClient.defaults.adapter = async config => { await gate.promise; throw new axios.CanceledError('canceled', config); };
    await act(async () => { renderer = create(<AuthContext.Provider value={authOf('ADMINISTRADOR')}><Probe studentId={59} onValue={v => { out.current = v; }} /></AuthContext.Provider>); });
    await act(async () => { void out.current!.download(9101); });
    await act(async () => { renderer.unmount(); gate.resolve('network'); });
    await flush();
    assert.deepEqual(download.events, []);
    download.restore();
  });
});

test('hook: sin el permiso no hace ninguna petición', async () => {
  for (const role of ROLES.filter(r => r !== 'ADMINISTRADOR')) {
    const out: { current?: HookValue } = {};
    await withApi(() => ({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }), async calls => {
      await mount(<Probe studentId={59} onValue={v => { out.current = v; }} />, role, async () => {
        assert.equal(out.current!.allowed, false, role);
        await act(async () => { await out.current!.download(9101); });
        assert.equal(calls.length, 0, role);
      });
    });
  }
});

test('botón: visible solo para ADMINISTRADOR', async () => {
  for (const role of ROLES) {
    await mount(<WithdrawalRecordButton studentId={59} enrollmentId={9101} />, role, async renderer => {
      const found = renderer.root.findAllByType('button').map(b => text(b));
      assert.deepEqual(found, role === 'ADMINISTRADOR' ? ['Descargar expediente de retiro'] : [], role);
    });
  }
});

test('botón: durante la carga se deshabilita, anuncia «Generando expediente…» y vuelve al terminar', async () => {
  const gate = deferred<Reply>();
  await withApi(() => gate.promise, async calls => {
    const events = await mount(<WithdrawalRecordButton studentId={59} enrollmentId={9101} label="Año escolar 2025, 4.° A" />, 'ADMINISTRADOR', async renderer => {
      const button = () => renderer.root.findByType('button');
      assert.equal(button().props['aria-busy'], false);
      assert.equal(renderer.root.findAll(n => n.props.id === 'withdrawal-record-9101').length > 0, true);
      await act(async () => { button().props.onClick(); });
      assert.equal(text(button()), 'Generando expediente…');
      assert.equal(button().props.disabled, true);
      assert.equal(button().props['aria-busy'], true);
      await act(async () => { gate.resolve({ status: 200, data: pdfBlob(), headers: PDF_HEADERS }); });
      await flush();
      assert.equal(text(button()), 'Descargar expediente de retiro');
      assert.equal(button().props.disabled, false);
      assert.equal(renderer.root.findAll(n => n.props.role === 'alert').length, 0);
    });
    assert.equal(calls.length, 1);
    assert.equal(events.length, 1);
  });
});

test('botón: un error se muestra con role=alert, sin texto del servidor, y «Reintentar» vuelve a pedir el PDF', async () => {
  let attempt = 0;
  await withApi(() => (++attempt === 1 ? { status: 500, data: errorBlob('INTERNAL_ERROR') } : { status: 200, data: pdfBlob(), headers: PDF_HEADERS }), async calls => {
    const events = await mount(<WithdrawalRecordButton studentId={59} enrollmentId={9101} />, 'ADMINISTRADOR', async renderer => {
      await act(async () => { renderer.root.findByType('button').props.onClick(); });
      await flush();
      const alert = renderer.root.findAll(n => n.props.role === 'alert')[0];
      assert.ok(alert);
      assert.match(text(alert), /No se pudo generar el expediente\. Intenta nuevamente\./);
      assert.doesNotMatch(text(alert), new RegExp(`${SERVER_TEXT}|${TRACE}`));
      const retry = renderer.root.findAllByType('button').find(b => text(b) === 'Reintentar');
      assert.ok(retry);
      await act(async () => { retry.props.onClick(); });
      await flush();
      assert.equal(renderer.root.findAll(n => n.props.role === 'alert').length, 0);
    });
    assert.equal(calls.length, 2);
    assert.equal(events.length, 1);
  });
});

// ── Simulación (MOCK) ───────────────────────────────────────────────────────

const NOW = new Date('2026-10-12T15:00:00Z');
async function mockApi() {
  const api = axios.create({ baseURL: 'http://localhost:8080/api', adapter: createMockAdapter({ latencyMs: 0, store: createMockStore(() => NOW), warn: () => {} }) });
  const login = async (email: string) => ({ headers: { Authorization: `Bearer ${(await api.post('/v1/auth/login', { email, password: 'cualquier-clave' })).data.token}` } });
  const get = async (url: string, email = 'admin@demo.local') => {
    try { return await api.get(url, { ...(await login(email)), responseType: 'blob' }); } catch (error) {
      assert.ok(isAxiosError(error));
      return error.response!;
    }
  };
  return { api, login, get };
}

test('mock: la matrícula retirada entrega un PDF simulado con nombre, no-store y marca', async () => {
  const { get } = await mockApi();
  const response = await get(PATH(59, 9101));
  assert.equal(response.status, 200);
  assert.match(String(response.headers['content-type']), /^application\/pdf/);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['content-disposition'], 'attachment; filename="expediente-retiro-C26000059-9101.pdf"');
  const body = await (response.data as Blob).text();
  assert.match(body, /^%PDF-/);
  assert.match(body, /MODO SIMULADO/);
});

test('mock: 404 si la matrícula no existe o es de otro alumno, y 404 si el alumno no existe', async () => {
  const { get } = await mockApi();
  const code = async (url: string) => { const r = await get(url); return [r.status, ((r.data as { code?: string }) ?? {}).code]; };
  assert.deepEqual(await code(PATH(59, 99999)), [404, 'ENROLLMENT_NOT_FOUND']);
  assert.deepEqual(await code(PATH(60, 9101)), [404, 'ENROLLMENT_NOT_FOUND']);
  assert.deepEqual(await code(PATH(99999, 9101)), [404, 'STUDENT_NOT_FOUND']);
});

test('mock: 409 si la matrícula existe pero no está retirada', async () => {
  const { get } = await mockApi();
  const response = await get(PATH(57, 501));
  assert.equal(response.status, 409);
  assert.equal((response.data as { code?: string }).code, 'WITHDRAWAL_RECORD_UNAVAILABLE');
});

test('mock: solo ADMINISTRADOR (403 para DIRECTIVO, DOCENTE, APODERADO y ESTUDIANTE)', async () => {
  const { get } = await mockApi();
  for (const email of ['secretaria@demo.local', 'docente@demo.local', 'padre@demo.local', 'alumno@demo.local']) {
    assert.equal((await get(PATH(59, 9101), email)).status, 403, email);
  }
});

test('mock: retirar una matrícula por la API habilita su expediente y el detalle no la muestra', async () => {
  const { api, login, get } = await mockApi();
  const admin = await login('admin@demo.local');
  assert.equal((await api.get('/v1/management/students/60', admin)).data.enrollmentId, 504);
  assert.equal((await get(PATH(60, 504))).status, 409);
  await api.patch('/v1/management/students/60/enrollments/504/withdraw', { withdrawalDate: '2026-10-01', withdrawalReason: 'Mudanza.' }, admin);
  assert.equal((await get(PATH(60, 504))).status, 200);
  const detail = (await api.get('/v1/management/students/60', admin)).data;
  assert.equal(detail.enrollmentId, null);
  assert.equal(detail.enrollmentStatus, null);
  const row = (await api.get('/v1/management/students', { ...admin, params: { search: 'Salas' } })).data.content[0];
  assert.equal(row.enrollmentId, null);
  assert.equal(row.enrollmentStatus, null);
});
