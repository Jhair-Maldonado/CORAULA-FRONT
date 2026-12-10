import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, AxiosHeaders } from 'axios';
import VistaAsistenciaDocente from '../feature/docente/vistas/asistencia/vistaAsistenciaDocente';
import TarjetaLecturasLector from '../feature/docente/vistas/asistencia/TarjetaLecturasLector';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import { toAttendanceMetricsView, latencyLabel, NO_READINGS } from '../src/adapters/teacherAttendanceMetricsAdapter';
import { teacherAttendanceMetricsFailure, teacherAttendanceService } from '../src/services/teacher/teacherAttendanceService';
import { useTeacherAttendanceMetrics, type UseTeacherAttendanceMetrics } from '../src/hooks/useTeacherAttendanceMetrics';
import type { TeacherAttendanceMetricsResponse } from '../src/types/teacherAttendanceApi';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { courseOf, httpError, renderWithSession, settle, teacher, text, withAdapter, type Route } from './helpers/docenteView';

// FRONT #184 (BIO-SIM-GESTION): métricas de lecturas del lector en la asistencia del docente. Datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const metrics = (over: Partial<TeacherAttendanceMetricsResponse> = {}): TeacherAttendanceMetricsResponse => ({
  scheduleId: 99, date: '2026-11-02', attempts: 12, failures: 1, failurePercent: 8.333, failureTargetMet: false, latencyP95Ms: 1200, latencyTargetMet: true, ...over,
});
const EMPTY = { attempts: 0, failures: 0, failurePercent: null, failureTargetMet: null, latencyP95Ms: null, latencyTargetMet: null } as const;

// ---------- Adapter ----------

test('adapter: valores completos, con coma decimal y chips por métrica', () => {
  const view = toAttendanceMetricsView(metrics());
  assert.equal(view.readingsLabel, '12 lecturas · 1 fallida (8,3 %)');
  assert.equal(view.failures.value, '8,3 %');
  assert.equal(view.failures.chip, 'Fuera de KPI');
  assert.equal(view.latency.value, 'p95 1,2 s');
  assert.equal(view.latency.chip, 'Cumple KPI');
  assert.equal(view.empty, false);
  const good = toAttendanceMetricsView(metrics({ attempts: 1, failures: 0, failurePercent: 0, failureTargetMet: true, latencyP95Ms: 2000 }));
  assert.equal(good.readingsLabel, '1 lectura · 0 fallidas (0,0 %)');
  assert.equal(good.failures.chip, 'Cumple KPI');
  assert.equal(good.latency.value, 'p95 2000 ms');
  assert.equal(toAttendanceMetricsView(metrics({ failures: 3, latencyTargetMet: false })).latency.chip, 'Fuera de KPI');
});

test('adapter: nulos -> «Sin lecturas del lector», sin chips ni valores inventados', () => {
  const view = toAttendanceMetricsView(metrics(EMPTY));
  assert.equal(view.empty, true);
  assert.equal(view.readingsLabel, NO_READINGS);
  assert.equal(view.failures.chip, null);
  assert.equal(view.latency.chip, null);
  assert.equal(view.failures.value, NO_READINGS);
  // Campos sueltos nulos con intentos: no se inventa el porcentaje ni el chip.
  const partial = toAttendanceMetricsView(metrics({ failurePercent: null, failureTargetMet: null, latencyP95Ms: null, latencyTargetMet: null }));
  assert.equal(partial.readingsLabel, '12 lecturas · 1 fallida');
  assert.equal(partial.failures.chip, null);
  assert.equal(partial.latency.value, NO_READINGS);
  assert.equal(latencyLabel(850), '850 ms');
  assert.equal(latencyLabel(1000), '1,0 s');
});

test('adapter: el redondeo no contradice el chip cerca de las metas (2040 ms, 1,96 %, 999,6 ms)', () => {
  assert.equal(latencyLabel(2040), '2040 ms');
  assert.equal(latencyLabel(1950), '1950 ms');
  assert.equal(latencyLabel(2060), '2,1 s');
  assert.equal(latencyLabel(999.6), '1,0 s');
  assert.equal(latencyLabel(999.4), '999 ms');
  const near = toAttendanceMetricsView(metrics({ attempts: 100, failures: 2, failurePercent: 1.96, failureTargetMet: true, latencyP95Ms: 2040, latencyTargetMet: false }));
  assert.equal(near.readingsLabel, '100 lecturas · 2 fallidas (1,96 %)');
  assert.equal(near.failures.value, '1,96 %');
  assert.equal(near.failures.chip, 'Cumple KPI');
  assert.equal(near.latency.value, 'p95 2040 ms');
  assert.equal(near.latency.chip, 'Fuera de KPI');
  assert.equal(toAttendanceMetricsView(metrics({ failurePercent: 3.456 })).failures.value, '3,5 %');
});

// ---------- Servicio y errores ----------

test('servicio: getMetrics valida curso, sesión y fecha antes de construir la URL (sin red)', async () => {
  await withAdapter(() => ({ data: metrics() }), async calls => {
    const bad: Array<[unknown, unknown, unknown]> = [[0, 99, '2026-11-02'], [301, -1, '2026-11-02'], [1.5, 99, '2026-11-02'], [301, 99, '2026-11-02/../x'], [301, 99, ''], ['301/..' as never, 99, '2026-11-02']];
    for (const [sc, schedule, date] of bad) {
      await assert.rejects(teacherAttendanceService.getMetrics(sc as number, schedule as number, date as string), (error: unknown) => {
        const failure = teacherAttendanceMetricsFailure(error);
        return failure.kind === 'error' && failure.message === 'La fecha o la sesión no son válidas para consultar las lecturas.';
      });
    }
    assert.deepEqual(calls, []);
  });
});

test('servicio: GET a section-courses/{id}/attendance/metrics con scheduleId y date', async () => {
  await withAdapter(() => ({ data: metrics() }), async calls => {
    const result = await teacherAttendanceService.getMetrics(301, 99, '2026-11-02');
    assert.equal(result.attempts, 12);
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/teacher/section-courses/301/attendance/metrics');
    assert.deepEqual(calls[0].params, { scheduleId: 99, date: '2026-11-02' });
  });
});

test('errores: 409 de sesión cerrada es informativo; 403, 404, 400 y red son errores con texto propio', () => {
  assert.deepEqual(teacherAttendanceMetricsFailure(httpError(409, { code: 'ATTENDANCE_SESSION_CLOSED', message: 'PRIVATE' })), { kind: 'closed' });
  const message = (error: unknown) => { const f = teacherAttendanceMetricsFailure(error); assert.equal(f.kind, 'error'); return f.kind === 'error' ? f.message : ''; };
  assert.equal(message(httpError(409, { code: 'OTRO' })), 'No se pudieron cargar las lecturas del lector. Intenta nuevamente.');
  assert.equal(message(httpError(403, { message: 'PRIVATE' })), 'No tienes permiso para ver las lecturas de este curso.');
  assert.equal(message(httpError(404)), 'La sesión ya no está disponible para tu cuenta.');
  assert.equal(message(httpError(400)), 'La fecha o la sesión no son válidas para consultar las lecturas.');
  assert.equal(message(new AxiosError('Network Error', 'ERR_NETWORK')), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  for (const status of [400, 403, 404, 500]) assert.ok(!message(httpError(status)).includes('detalle'), String(status));
});

// ---------- Mock del backend ----------

test('mock: tres casos por horario, 403 de otro curso, 404 de otro horario, 409 sin clase y 400', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken('docente@demo.local', 'DOCENTE');
  const original = httpClient.defaults.adapter;
  httpClient.defaults.adapter = config => mock({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
  try {
    const status = async (sc: number, params: Record<string, unknown>) => {
      try { return { status: 200, data: (await httpClient.get(`/v1/teacher/section-courses/${sc}/attendance/metrics`, { params })).data }; }
      catch (error) { const response = (error as AxiosError<{ code?: string }>).response!; return { status: response.status, data: response.data }; }
    };
    const monday = '2026-11-02';
    const a = await status(301, { scheduleId: 401, date: monday });
    assert.equal(a.status, 200);
    assert.equal((a.data as TeacherAttendanceMetricsResponse).attempts, 12);
    const empty = (await status(302, { scheduleId: 402, date: monday })).data as TeacherAttendanceMetricsResponse;
    assert.deepEqual([empty.attempts, empty.failurePercent, empty.latencyP95Ms], [0, null, null]);
    assert.equal(((await status(301, { scheduleId: 401, date: monday })).data as TeacherAttendanceMetricsResponse).latencyTargetMet, true);
    assert.equal((await status(304, { scheduleId: 404, date: monday })).status, 403, 'curso de otro docente');
    assert.equal((await status(301, { scheduleId: 402, date: monday })).status, 404);
    const closed = await status(301, { scheduleId: 401, date: '2026-11-01' });
    assert.equal(closed.status, 409);
    assert.equal((closed.data as { code: string }).code, 'ATTENDANCE_SESSION_CLOSED');
    assert.equal((await status(301, { date: monday })).status, 400);
  } finally { httpClient.defaults.adapter = original; }
});

// ---------- Hook ----------

type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
const auth = (role: Auth['role']): Auth => ({
  token: 'synthetic', role, status: 'authenticated', sessionValid: true, login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
});

async function probe(args: [number | null, number | null, string, boolean?], route: Route, run: (get: () => UseTeacherAttendanceMetrics, calls: unknown[]) => Promise<void>) {
  let latest!: UseTeacherAttendanceMetrics;
  function Probe() { latest = useTeacherAttendanceMetrics(...args); return null; }
  await withAdapter(route, async calls => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Probe />); });
    await settle();
    try { await run(() => latest, calls); } finally { await act(async () => { renderer.unmount(); }); }
  });
}

test('hook: sin sesión (scheduleId nulo), sin fecha o sin permiso no llama al backend', async () => {
  for (const args of [[301, null, '2026-11-02'], [301, 99, ''], [301, 99, '2026-11-02', false]] as Array<[number, number | null, string, boolean?]>) {
    await probe(args, () => ({ data: metrics() }), async (get, calls) => {
      assert.deepEqual(calls, []);
      assert.equal(get().state.status, 'idle');
    });
  }
});

test('hook: con sesión consulta y devuelve la vista; 409 es «closed» y no es error; 403 es error y Reintentar reconsulta', async () => {
  await probe([301, 99, '2026-11-02'], () => ({ data: metrics() }), async (get, calls) => {
    assert.equal(calls.length, 1);
    const state = get().state;
    assert.equal(state.status, 'ready');
    if (state.status === 'ready') assert.equal(state.view.readingsLabel, '12 lecturas · 1 fallida (8,3 %)');
  });
  await probe([301, 99, '2026-11-02'], () => httpError(409, { code: 'ATTENDANCE_SESSION_CLOSED' }), async get => {
    assert.equal(get().state.status, 'closed');
  });
  let fail = true;
  await probe([301, 99, '2026-11-02'], () => (fail ? httpError(403) : { data: metrics(EMPTY) }), async (get, calls) => {
    assert.equal(get().state.status, 'error');
    fail = false;
    await act(async () => { get().reload(); });
    await settle();
    assert.equal(calls.length, 2);
    assert.equal(get().state.status, 'ready');
  });
});

// ---------- Tarjeta y vista ----------

const DATE = '2026-11-02';
const session = {
  scheduleId: 99, startTime: '08:00', endTime: '09:30', classroom: 'Aula 1', totalStudents: 1, presentCount: 0, lateCount: 0, absenceCount: 0, pendingCount: 1,
  students: [{ enrollmentId: 101, studentId: 1, studentCode: 'E101', fullName: 'Ana Arias', attendanceId: null, status: null, justificationStatus: null }],
};
function viewRoute(metricsReply: () => ReturnType<Route>): Route {
  return call => {
    if (call.url === '/v1/teacher/me') return { data: teacher };
    if (call.url === '/v1/teacher/courses') return { data: [courseOf(301)] };
    if (/^\/v1\/teacher\/courses\/\d+\/attendance$/.test(call.url)) return { data: { sectionCourseId: 301, courseName: 'Curso 301', grade: 3, sectionName: 'A', date: DATE, sessions: [session] } };
    if (call.url === '/v1/teacher/section-courses/301/attendance/metrics') return metricsReply();
    throw new Error(`inesperada ${call.method} ${call.url}`);
  };
}
const mountView = (role: Auth['role']) => <AuthContext.Provider value={auth(role)}><VistaAsistenciaDocente initialDate={DATE} /></AuthContext.Provider>;

test('vista: DOCENTE ve la tarjeta con las lecturas y los chips; la consulta usa curso, sesión y fecha', async () => {
  await withAdapter(viewRoute(() => ({ data: metrics() })), async calls => {
    await renderWithSession(mountView('DOCENTE'), async renderer => {
      const t = text(renderer.root);
      for (const expected of ['Lecturas del lector', '12 lecturas · 1 fallida (8,3 %)', 'p95 1,2 s', 'Fuera de KPI', 'Cumple KPI']) assert.ok(t.includes(expected), expected);
      const call = calls.find(c => c.url.endsWith('/metrics'))!;
      assert.equal(call.url, '/v1/teacher/section-courses/301/attendance/metrics');
      assert.deepEqual(call.params, { scheduleId: 99, date: DATE });
      assert.ok(!/ATTEMPTS|failureTargetMet|latencyP95Ms/.test(t));
    });
  });
});

test('vista: sin lecturas, sesión no abierta (409) y error con Reintentar', async () => {
  await withAdapter(viewRoute(() => ({ data: metrics(EMPTY) })), async () => {
    await renderWithSession(mountView('DOCENTE'), async renderer => { assert.ok(text(renderer.root).includes('Sin lecturas del lector')); });
  });
  await withAdapter(viewRoute(() => httpError(409, { code: 'ATTENDANCE_SESSION_CLOSED' })), async () => {
    await renderWithSession(mountView('DOCENTE'), async renderer => {
      assert.ok(text(renderer.root).includes('La sesión no está abierta'));
      assert.equal(renderer.root.findAll(n => n.props.role === 'alert' && text(n).includes('lecturas')).length, 0, 'no es un error');
    });
  });
  let fail = true;
  await withAdapter(viewRoute(() => (fail ? httpError(404) : { data: metrics() })), async () => {
    await renderWithSession(mountView('DOCENTE'), async renderer => {
      assert.ok(renderer.root.findAll(n => n.props.role === 'alert').some(n => text(n).includes('La sesión ya no está disponible para tu cuenta.')));
      fail = false;
      const retry = renderer.root.findAll(n => n.type === 'button' && text(n) === 'Reintentar')[0];
      await act(async () => { retry.props.onClick(); });
      await settle();
      assert.ok(text(renderer.root).includes('12 lecturas'));
    });
  });
});

test('vista: otro rol no ve la tarjeta ni llama a las métricas', async () => {
  await withAdapter(viewRoute(() => ({ data: metrics() })), async calls => {
    await renderWithSession(mountView('ADMINISTRADOR'), async renderer => {
      assert.ok(!text(renderer.root).includes('Lecturas del lector'));
      assert.equal(calls.filter(c => c.url.endsWith('/metrics')).length, 0);
    });
  });
});

test('tarjeta: sin sesión seleccionada no pinta nada', async () => {
  await withAdapter(() => ({ data: metrics() }), async calls => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<TarjetaLecturasLector sectionCourseId={301} scheduleId={null} date={DATE} canRead />); });
    assert.equal(renderer.toJSON(), null);
    assert.deepEqual(calls, []);
    await act(async () => { renderer.unmount(); });
  });
});

