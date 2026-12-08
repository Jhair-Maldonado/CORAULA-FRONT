import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AxiosError, CanceledError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { PadreProvider, usePadre } from '../src/components/padres/PadreContext';
import PantallaPrincipalPadre from '../feature/padre/vistas/pantallaPrincipal/pantallaPrincipalPadre';
import PadrePage from '../src/app/padre/page';
import { guardianModuloDeRuta, guardianModuloUsaBackend } from '../src/services/padres/guardianModules';
import { GUARDIAN_NOT_GUARDIAN } from '../src/services/padres/guardianErrors';
import type { GuardianStudentResponse } from '../src/types/guardianApi';

// Inicio del apoderado (FRONT #214): datos sintéticos, sin red (adaptador HTTP sustituido). Una prueba usa el
// adaptador simulado (createMockAdapter) para comprobar los fixtures del modo MOCK.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
if (typeof globalThis.self === 'undefined') Object.assign(globalThis, { self: globalThis });
process.env.NEXT_PUBLIC_USE_MOCKS = 'false';

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as AppRouterInstance;

const ANA: GuardianStudentResponse = { studentId: 57, studentCode: 'C26000057', fullName: 'Ana Arias Prueba', grade: 5, sectionName: 'A' };
const LUIS: GuardianStudentResponse = { studentId: 58, studentCode: null, fullName: 'Luis Arias Prueba', grade: 1, sectionName: 'B' };
const SOFIA: GuardianStudentResponse = { studentId: 61, studentCode: null, fullName: 'Sofía Arias Prueba', grade: 5, sectionName: 'A' };

type Course = [area: string, name: string, grade: number | null];
const published = (id: number, number: number, publishedAt = '2026-10-09T23:30:00-05:00') => ({
  bimesterId: id, number, name: `Bimestre ${number}`, academicPeriodId: 1, academicPeriodName: 'Año escolar 2026', publishedAt, revision: 1,
});
const reportOf = (studentId: number, id: number, number: number, courses: Course[]) => ({
  student: { id: studentId, code: null, fullName: studentId === 57 ? ANA.fullName : LUIS.fullName },
  section: { id: 10, name: 'A', grade: 5, level: 'PRIMARY' },
  period: { id: 1, name: 'Año escolar 2026' },
  bimester: { id, number, name: `Bimestre ${number}` },
  courses: courses.map(([areaName, name, grade]) => ({ name, areaName, criteria: [{ name: 'Criterio', grade }], grade })),
  areas: [], publishedAt: '2026-10-09T23:30:00-05:00', revision: 1,
});
// Ana: III Bimestre con 2 cursos en riesgo (promedio simple 10,2); II Bimestre con un curso sin nota (promedio 14,5).
const ANA_REPORTS: Record<number, ReturnType<typeof reportOf>> = {
  13: reportOf(57, 13, 3, [['Matemática', 'Matemática', 9], ['Comunicación', 'Comunicación', 10.5], ['Arte', 'Arte y Cultura', 11]]),
  12: reportOf(57, 12, 2, [['Matemática', 'Matemática', 14], ['Comunicación', 'Comunicación', 15], ['Arte', 'Arte y Cultura', null]]),
};
const PUBLISHED: Record<number, ReturnType<typeof published>[]> = {
  57: [published(13, 3), published(12, 2, '2026-07-24T10:00:00-05:00')],
  58: [published(22, 1, '2026-05-15T10:00:00-05:00')],
  61: [],
};

type Call = { url: string; params: Record<string, unknown>; signal?: AbortSignal };
type Reply = { status: number; data: unknown } | 'network';
type Route = (call: Call) => Reply | undefined | Promise<Reply | undefined>;
type Harness = {
  renderer: ReactTestRenderer; calls: Call[]; text: () => string;
  count: (suffix: string) => number;
  buttons: (label: string) => ReactTestInstance[];
  click: (label: string) => Promise<void>;
  tab: (label: string) => Promise<void>;
  selectHijo: (id: string) => Promise<void>;
  links: () => string[];
  ctx: () => ReturnType<typeof usePadre>;
};

const incidents = [
  { id: 1, occurredAt: '2026-11-01T15:05:00Z', severity: 'LEVE', description: 'Llegó sin el material solicitado.', courseName: 'Matemática' },
  { id: 2, occurredAt: '2026-10-28T16:40:00Z', severity: 'MODERADA', description: 'Discusión durante el recreo.', courseName: 'Comunicación' },
  { id: 3, occurredAt: '2026-10-20T14:15:00Z', severity: 'GRAVE', description: 'Agresión a un compañero.', courseName: 'Arte y Cultura' },
];

function attendanceOf(studentId: number, from: string, to: string, empty = false) {
  const record = (attendanceId: number, date: string, status: string) => ({
    date, courseName: 'Matemática', startTime: '08:00', endTime: '09:30', status, attendanceId, justified: false, justification: null,
  });
  const records = empty ? [] : [record(1, from, 'PRESENTE'), record(2, from, 'PRESENTE'), record(3, to, 'PRESENTE'), record(4, to, 'TARDANZA')];
  return {
    studentId, from, to, records,
    summary: { total: records.length, present: records.filter(r => r.status === 'PRESENTE').length, late: records.filter(r => r.status === 'TARDANZA').length, absent: 0 },
  };
}

/** Respuestas por defecto; `route` puede sustituir cualquiera devolviendo una respuesta (undefined = por defecto). */
function defaults(call: Call): Reply {
  const m = /\/students\/(\d+)\/(bimesters\/published|bimesters\/(\d+)\/report|attendance|incidents)$/.exec(call.url);
  if (!m) return { status: 404, data: { message: 'x' } };
  const studentId = Number(m[1]);
  if (m[2] === 'bimesters/published') return { status: 200, data: PUBLISHED[studentId] ?? [] };
  if (m[3]) {
    const id = Number(m[3]);
    const data = studentId === 57 ? ANA_REPORTS[id] : reportOf(studentId, id, 1, [['Matemática', 'Matemática', 16]]);
    return { status: 200, data };
  }
  if (m[2] === 'attendance') return { status: 200, data: attendanceOf(studentId, String(call.params.from), String(call.params.to), studentId === 61) };
  const empty = studentId === 61;
  return { status: 200, data: { content: empty ? [] : incidents, page: 0, size: 3, totalElements: empty ? 0 : 5, totalPages: empty ? 0 : 2 } };
}

const text = (n: ReactTestInstance): string => n.children.map(c => (typeof c === 'string' ? c : text(c))).join('');

async function view(route: Route | null, run: (h: Harness) => Promise<void>, students: GuardianStudentResponse[] = [ANA, LUIS]) {
  const original = httpClient.defaults.adapter;
  const calls: Call[] = [];
  httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const call: Call = { url: String(config.url), params: (config.params ?? {}) as Record<string, unknown>, signal: config.signal as AbortSignal | undefined };
    calls.push(call);
    const reply: Reply = call.url === '/v1/guardian/students'
      ? { status: 200, data: students }
      : (await route?.(call)) ?? defaults(call);
    if (call.signal?.aborted) throw new CanceledError('canceled', config);
    if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = { data: reply.data, status: reply.status, statusText: '', headers: {}, config } as AxiosResponse;
    if (reply.status >= 400) throw new AxiosError('fail', 'ERR_BAD_REQUEST', config, undefined, response);
    return response;
  };
  let ctx!: ReturnType<typeof usePadre>;
  function Probe() { ctx = usePadre(); return null; }
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => {
      renderer = create(<AppRouterContext.Provider value={router}><PadreProvider><Probe /><PantallaPrincipalPadre /></PadreProvider></AppRouterContext.Provider>);
    });
    const buttons = (label: string) => renderer.root.findAll(n => n.type === 'button' && text(n).includes(label));
    await run({
      renderer, calls, text: () => text(renderer.root),
      count: suffix => calls.filter(c => c.url.endsWith(suffix)).length,
      buttons,
      click: async label => {
        const node = buttons(label)[0];
        assert.ok(node, `botón «${label}»`);
        await act(async () => { node.props.onClick(); });
      },
      tab: async label => {
        const node = renderer.root.findAll(n => n.type === 'button' && n.props.role === 'tab' && text(n) === label)[0];
        assert.ok(node, `pestaña «${label}»`);
        await act(async () => { node.props.onClick(); });
      },
      selectHijo: async id => { await act(async () => { ctx.setSelectedHijoId(id); }); },
      links: () => renderer.root.findAll(n => n.type === 'a').map(n => String(n.props.href)),
      ctx: () => ctx,
    });
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
  }
}

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
const gate = () => { let open!: () => void; const promise = new Promise<void>(resolve => { open = resolve; }); return { promise, open }; };

// ── Registro del módulo ─────────────────────────────────────────────────────

test('/padre es un módulo real con coincidencia exacta; /padre/mensajeria es real y una ruta sin registrar no hereda de /padre', () => {
  assert.equal(guardianModuloDeRuta('/padre'), 'inicio');
  assert.equal(guardianModuloUsaBackend('inicio'), true);
  assert.equal(guardianModuloDeRuta('/padre/mensajeria'), 'mensajeria');
  assert.equal(guardianModuloDeRuta('/padre/otra'), null);
  assert.equal(guardianModuloDeRuta('/padre/hijos/57'), 'hijos');
});

// ── Contenedor ──────────────────────────────────────────────────────────────

test('contenedor: esqueleto mientras carga el contexto, sin pedir libretas ni asistencia', async () => {
  const students = gate();
  const original = httpClient.defaults.adapter;
  const calls: string[] = [];
  httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    calls.push(String(config.url));
    await students.promise;
    return { data: [ANA], status: 200, statusText: '', headers: {}, config } as AxiosResponse;
  };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<AppRouterContext.Provider value={router}><PadreProvider><PantallaPrincipalPadre /></PadreProvider></AppRouterContext.Provider>); });
    assert.ok(renderer.root.findAll(n => n.props.role === 'status' && n.props['aria-label'] === 'Cargando panel').length > 0);
    assert.doesNotMatch(text(renderer.root), /No hay hijos registrados/);
    assert.deepEqual(calls, ['/v1/guardian/students']);
  } finally {
    students.open();
    await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
  }
});

test('contenedor: error del contexto con «Reintentar» que vuelve a pedir los estudiantes', async () => {
  const original = httpClient.defaults.adapter;
  let studentCalls = 0;
  httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    if (config.url === '/v1/guardian/students') {
      studentCalls++;
      if (studentCalls === 1) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      return { data: [ANA], status: 200, statusText: '', headers: {}, config } as AxiosResponse;
    }
    const call = { url: String(config.url), params: (config.params ?? {}) as Record<string, unknown> };
    const reply = defaults(call) as { status: number; data: unknown };
    return { data: reply.data, status: reply.status, statusText: '', headers: {}, config } as AxiosResponse;
  };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<AppRouterContext.Provider value={router}><PadreProvider><PantallaPrincipalPadre /></PadreProvider></AppRouterContext.Provider>); });
    const out = text(renderer.root);
    assert.match(out, /No se pudieron cargar tus estudiantes/);
    assert.match(out, /No se pudo conectar con el servidor/);
    assert.doesNotMatch(out, /No hay hijos registrados/);
    const retry = renderer.root.findAll(n => n.type === 'button' && text(n) === 'Reintentar')[0];
    await act(async () => { retry.props.onClick(); });
    await settle();
    assert.equal(studentCalls, 2);
    assert.match(text(renderer.root), /Resumen General/);
  } finally {
    await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
  }
});

test('contenedor: «sin hijos» solo con la carga terminada y la lista vacía, sin peticiones del panel', async () => {
  await view(null, async h => {
    assert.match(h.text(), /No hay hijos registrados en tu cuenta/);
    assert.equal(h.calls.length, 1);
  }, []);
});

// ── Resumen ─────────────────────────────────────────────────────────────────

test('Resumen con datos: KPIs reales, libreta, incidencias, gráfico y enlaces; sin datos inventados ni técnicos (R8)', async () => {
  await view(null, async h => {
    await settle();
    const out = h.text();
    assert.match(out, /Ana 5° Grado/, 'selector de hijos');
    assert.match(out, /10,2\s*\/ 20/, 'promedio simple del III Bimestre');
    assert.match(out, /Bimestre 3/);
    assert.match(out, /75%/, 'asistencia de 30 días: 3 de 4 sesiones');
    assert.match(out, /Últimos 30 días/);
    assert.match(out, /Cursos en riesgo/);
    assert.match(out, /Bimestre 3 publicado el 09\/10\/2026/);
    assert.match(out, /Hoy registra 1 tardanza/);
    assert.match(out, /Llegó sin el material solicitado\./);
    assert.match(out, /Gravedad: Leve/);
    assert.match(out, /5 incidencias en los últimos 30 días/);
    assert.match(out, /Promedio simple de los cursos \(referencial\)/);
    assert.match(out, /Bimestre 2: 14,5 sobre 20/);
    assert.match(out, /Bimestre 3: 10,2 sobre 20/);
    assert.deepEqual(h.links().filter(href => href.startsWith('/padre/')).sort(), ['/padre/asistencia', '/padre/incidencias', '/padre/libreta']);
    // Lo retirado: ruta de hoy, próximo curso, hora de entrada, tendencia, «hace 5 min» y año fijo.
    assert.doesNotMatch(out, /Ruta de Hoy|Próximo|entró|vs anterior|hace 5 min|Evolución Anual/);
    // R8: sin ISO, enums crudos ni ids.
    assert.doesNotMatch(out, /\d{4}-\d{2}-\d{2}/);
    assert.doesNotMatch(out, /\b(LEVE|MODERADA|GRAVE|PRESENTE|TARDANZA|INASISTENCIA)\b/);
    assert.doesNotMatch(out, /\b(57|58|bimesterId|attendanceId)\b/);
  });
});

test('Resumen sin datos: sin libretas (con enlace a la libreta), sin incidencias y sin asistencia registrada', async () => {
  await view(null, async h => {
    await settle();
    const out = h.text();
    assert.match(out, /Aún no hay libretas publicadas/);
    assert.match(out, /Sin incidencias/);
    assert.match(out, /Sin registros/);
    assert.ok(h.links().includes('/padre/libreta'));
    assert.doesNotMatch(out, /Promedio simple de los cursos \(referencial\)Sin/);
    assert.equal(h.renderer.root.findAll(n => n.type === 'ul' && n.props['aria-label'] === 'Valores del gráfico').length, 0);
  }, [SOFIA]);
});

test('Resumen: un bimestre publicado = un punto', async () => {
  await view(null, async h => {
    await settle();
    const items = h.renderer.root.findByProps({ 'aria-label': 'Valores del gráfico' }).findAllByType('li').map(text);
    assert.deepEqual(items, ['Bimestre 1: 16,0 sobre 20']);
  }, [LUIS]);
});

test('Resumen: el error de un bloque tiene su propio «Reintentar» y no repite las demás consultas', async () => {
  let incidentCalls = 0;
  await view(call => {
    if (call.url.endsWith('/incidents') && ++incidentCalls === 1) return { status: 500, data: { message: 'texto interno del servidor' } };
    return undefined;
  }, async h => {
    await settle();
    assert.match(h.text(), /No se pudieron cargar las incidencias\. Intenta nuevamente\./);
    assert.doesNotMatch(h.text(), /texto interno del servidor/);
    assert.match(h.text(), /10,2\s*\/ 20/, 'los demás bloques siguen mostrando sus datos');
    const before = { published: h.count('/bimesters/published'), reports: h.count('/report'), attendance: h.count('/attendance') };
    await h.click('Reintentar');
    await settle();
    assert.equal(h.count('/incidents'), 2);
    assert.deepEqual({ published: h.count('/bimesters/published'), reports: h.count('/report'), attendance: h.count('/attendance') }, before);
    assert.match(h.text(), /Llegó sin el material solicitado\./);
    assert.equal(h.buttons('Reintentar').length, 0);
  });
});

test('Resumen con 403: mensaje de permisos y ningún «Reintentar»', async () => {
  await view(call => (call.url.includes('/students/') ? { status: 403, data: {} } : undefined), async h => {
    await settle();
    assert.ok(h.text().includes(GUARDIAN_NOT_GUARDIAN));
    assert.equal(h.buttons('Reintentar').length, 0);
  });
});

test('Resumen: si falla la lista de publicados, el bloque muestra el error con reintento que repite todo', async () => {
  let published = 0;
  await view(call => (call.url.endsWith('/bimesters/published') && ++published === 1 ? { status: 500, data: {} } : undefined), async h => {
    await settle();
    assert.match(h.text(), /No se pudieron cargar las libretas publicadas\./);
    assert.ok(h.buttons('Reintentar').length > 0);
    await h.click('Reintentar');
    await settle();
    assert.equal(h.count('/bimesters/published'), 2);
    assert.match(h.text(), /10,2\s*\/ 20/);
  });
});

// ── Calificaciones y libretas ───────────────────────────────────────────────

test('Calificaciones: una columna por bimestre, «—» sin nota, orden área→curso y enlace a la libreta completa', async () => {
  await view(null, async h => {
    await settle();
    await h.tab('Calificaciones');
    const table = h.renderer.root.findByProps({ 'aria-label': 'Notas por curso y bimestre' });
    const headers = table.findAllByType('th').map(text);
    assert.deepEqual(headers, ['Área', 'Curso', 'Bimestre 2', 'Bimestre 3']);
    const rows = table.findAllByType('tbody')[0].findAllByType('tr').map(tr => tr.findAllByType('td').map(text));
    assert.deepEqual(rows, [
      ['Arte', 'Arte y Cultura', '—', '11'],
      ['Comunicación', 'Comunicación', '15', '10,50'],
      ['Matemática', 'Matemática', '14', '9'],
    ]);
    const failing = table.findAll(n => n.type === 'span' && n.props['data-failing'] === 'true').map(text);
    assert.deepEqual(failing, ['10,50', '9']);
    assert.ok(h.links().includes('/padre/libreta'));
    assert.match(h.text(), /Ver libreta completa/);
    assert.doesNotMatch(h.text(), /Carla Ruiz|Sarah Smith|Competencias/);
  });
});

test('Calificaciones sin libretas publicadas: estado vacío con enlace a la libreta', async () => {
  await view(null, async h => {
    await settle();
    await h.tab('Calificaciones');
    assert.match(h.text(), /Aún no hay libretas publicadas/);
    assert.ok(h.links().includes('/padre/libreta'));
    assert.equal(h.renderer.root.findAllByType('table').length, 0);
  }, [SOFIA]);
});

test('una libreta que falla: las demás se muestran, con aviso y «Reintentar» solo de esa', async () => {
  let failures = 0;
  await view(call => (call.url.endsWith('/bimesters/12/report') && ++failures === 1 ? { status: 500, data: { message: 'texto interno' } } : undefined), async h => {
    await settle();
    // Resumen: el gráfico usa la libreta que cargó.
    assert.match(h.text(), /Bimestre 3: 10,2 sobre 20/);
    assert.doesNotMatch(h.text(), /Bimestre 2: /);
    assert.match(h.text(), /No se pudo cargar la libreta del Bimestre 2\./);
    assert.doesNotMatch(h.text(), /texto interno/);
    await h.tab('Calificaciones');
    const table = h.renderer.root.findByProps({ 'aria-label': 'Notas por curso y bimestre' });
    assert.deepEqual(table.findAllByType('th').map(text), ['Área', 'Curso', 'Bimestre 3']);
    assert.match(h.text(), /No se pudo cargar la libreta del Bimestre 2\./);
    const before = { published: h.count('/bimesters/published'), r13: h.count('/bimesters/13/report'), attendance: h.count('/attendance') };
    await h.click('Reintentar');
    await settle();
    assert.equal(h.count('/bimesters/12/report'), 2, 'solo se repite la libreta fallida');
    assert.deepEqual({ published: h.count('/bimesters/published'), r13: h.count('/bimesters/13/report'), attendance: h.count('/attendance') }, before);
    assert.deepEqual(h.renderer.root.findByProps({ 'aria-label': 'Notas por curso y bimestre' }).findAllByType('th').map(text), ['Área', 'Curso', 'Bimestre 2', 'Bimestre 3']);
    assert.doesNotMatch(h.text(), /No se pudo cargar la libreta/);
  });
});

test('una libreta con 403: mensaje de permisos sin reintento; el resto se muestra', async () => {
  await view(call => (call.url.endsWith('/bimesters/12/report') ? { status: 403, data: {} } : undefined), async h => {
    await settle();
    await h.tab('Calificaciones');
    assert.ok(h.text().includes(GUARDIAN_NOT_GUARDIAN));
    assert.equal(h.buttons('Reintentar').length, 0);
    assert.match(h.text(), /Bimestre 3/);
  });
});

test('las libretas se piden una vez por hijo, en paralelo; cambiar de pestaña no repite; cambiar de hijo cancela y vuelve a pedir', async () => {
  const open = gate();
  let h58 = false;
  await view(async call => {
    if (call.url.includes('/students/57/bimesters/') && call.url.endsWith('/report')) await open.promise;
    if (call.url.includes('/students/58/')) h58 = true;
    return undefined;
  }, async h => {
    await settle();
    // Ambas libretas de Ana están en vuelo a la vez (paralelo) y todavía no se resolvió ninguna.
    const reports57 = h.calls.filter(c => c.url.endsWith('/report'));
    assert.deepEqual(reports57.map(c => c.url).sort(), ['/v1/guardian/students/57/bimesters/12/report', '/v1/guardian/students/57/bimesters/13/report']);
    assert.ok(reports57.every(c => !c.signal?.aborted));
    open.open();
    await settle();
    for (const label of ['Calificaciones', 'Asistencia', 'Resumen General', 'Calificaciones']) await h.tab(label);
    await settle();
    assert.equal(h.count('/bimesters/published'), 1);
    assert.equal(h.count('/report'), 2);
    assert.equal(h.count('/attendance'), 1);
    assert.equal(h.count('/incidents'), 1);
    // Cambiar de hijo: se piden las suyas; las de Ana ya no se repiten.
    await h.selectHijo('58');
    await settle();
    assert.ok(h58);
    assert.deepEqual(h.calls.filter(c => c.url.includes('/students/58/')).map(c => c.url).sort(), [
      '/v1/guardian/students/58/attendance', '/v1/guardian/students/58/bimesters/22/report', '/v1/guardian/students/58/bimesters/published', '/v1/guardian/students/58/incidents',
    ]);
    assert.equal(h.calls.filter(c => c.url.includes('/students/57/')).length, 5);
    assert.match(h.text(), /Bimestre 1/);
  });
});

test('cambiar de hijo con libretas en vuelo cancela las anteriores y descarta sus respuestas', async () => {
  const open = gate();
  await view(async call => {
    if (call.url.includes('/students/57/bimesters/') && call.url.endsWith('/report')) await open.promise;
    return undefined;
  }, async h => {
    await settle();
    const pending = h.calls.filter(c => c.url.includes('/students/57/') && c.url.endsWith('/report'));
    assert.equal(pending.length, 2);
    await h.selectHijo('58');
    await settle();
    assert.ok(pending.every(c => c.signal?.aborted), 'las libretas de Ana se cancelaron');
    open.open();
    await settle();
    // Con la respuesta tardía de Ana no se pinta nada suyo en el panel de Luis.
    const out = h.text();
    assert.match(out, /Bimestre 1: 16,0 sobre 20/);
    assert.doesNotMatch(out, /Bimestre 3: 10,2/);
  });
});

// ── Asistencia y Horario ────────────────────────────────────────────────────

test('pestaña Asistencia: resumen de 30 días, estado de hoy y enlace «Ver detalle»; no repite la petición', async () => {
  await view(null, async h => {
    await settle();
    await h.tab('Asistencia');
    const out = h.text();
    assert.match(out, /Total de sesiones/);
    assert.match(out, /Tardanzas/);
    assert.match(out, /Hoy registra 1 tardanza/);
    assert.ok(h.links().includes('/padre/asistencia'));
    assert.match(out, /Ver detalle/);
    assert.equal(h.count('/attendance'), 1, 'la misma petición de 30 días que usa el Resumen');
    assert.equal(h.calls.find(c => c.url.endsWith('/attendance'))?.params.from !== h.calls.find(c => c.url.endsWith('/attendance'))?.params.to, true);
  });
});

test('pestaña Asistencia sin sesiones: estado vacío', async () => {
  await view(null, async h => {
    await settle();
    await h.tab('Asistencia');
    assert.match(h.text(), /No hay sesiones con asistencia registrada en los últimos 30 días\./);
    assert.doesNotMatch(h.text(), /Total de sesiones/);
  }, [SOFIA]);
});

test('pestaña Asistencia con error: mensaje y reintento; con 403 sin reintento', async () => {
  let attendance = 0;
  await view(call => (call.url.endsWith('/attendance') && ++attendance === 1 ? { status: 500, data: {} } : undefined), async h => {
    await settle();
    await h.tab('Asistencia');
    assert.match(h.text(), /No se pudo cargar la asistencia\. Intenta nuevamente\./);
    await h.click('Reintentar');
    await settle();
    assert.equal(h.count('/attendance'), 2);
    assert.match(h.text(), /Total de sesiones/);
  });
  await view(call => (call.url.endsWith('/attendance') ? { status: 403, data: {} } : undefined), async h => {
    await settle();
    await h.tab('Asistencia');
    assert.ok(h.text().includes(GUARDIAN_NOT_GUARDIAN));
    assert.equal(h.buttons('Reintentar').length, 0);
  });
});

test('no hay pestaña Horario y ninguna pestaña del panel muestra aviso de «en construcción»', async () => {
  await view(null, async h => {
    await settle();
    assert.equal(h.renderer.root.findAll(n => n.type === 'button' && n.props.role === 'tab' && /Horario/.test(text(n))).length, 0);
    for (const label of ['Resumen General', 'Calificaciones', 'Asistencia']) {
      await h.tab(label);
      await settle();
      assert.doesNotMatch(h.text(), /construcción|Horario Semanal|RECREO/, label);
      assert.equal(h.renderer.root.findAll(n => n.props.role === 'status' && typeof n.type === 'string' && text(n).startsWith('Módulo en construcción')).length, 0, label);
    }
  });
});

test('las pestañas conservan el marco de carpeta: lista de pestañas, una activa y panel', async () => {
  await view(null, async h => {
    await settle();
    const tabs = h.renderer.root.findAll(n => n.type === 'button' && n.props.role === 'tab');
    assert.deepEqual(tabs.map(text), ['Resumen General', 'Calificaciones', 'Asistencia']);
    assert.deepEqual(tabs.map(t => t.props['aria-selected']), [true, false, false]);
    await h.tab('Asistencia');
    assert.deepEqual(h.renderer.root.findAll(n => n.type === 'button' && n.props.role === 'tab').map(t => t.props['aria-selected']), [false, false, true]);
  });
});

// ── Página y modo MOCK ──────────────────────────────────────────────────────

test('página en MOCK: los fixtures del apoderado responden el panel (3 bimestres, curso sin nota, hijo sin libretas)', async () => {
  const saved = { mode: process.env.NEXT_PUBLIC_APP_MODE, mocks: process.env.NEXT_PUBLIC_USE_MOCKS };
  const globals = (['window', 'localStorage'] as const).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const original = httpClient.defaults.adapter;
  process.env.NEXT_PUBLIC_APP_MODE = 'MOCK';
  delete process.env.NEXT_PUBLIC_USE_MOCKS;
  httpClient.defaults.adapter = createMockAdapter({ latencyMs: 0, store: createMockStore(), warn: () => {} });
  let renderer!: ReactTestRenderer;
  let ctx!: ReturnType<typeof usePadre>;
  function Probe() { ctx = usePadre(); return null; }
  const rendered = () => text(renderer.root);
  const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
  try {
    const { data } = await httpClient.post('/v1/auth/login', { email: 'padre@demo.local', password: 'cualquier-clave' });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() { return true; } } });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => (k === 'token' ? data.token : null) } });
    await act(async () => { renderer = create(<AppRouterContext.Provider value={router}><PadreProvider><Probe /><PadrePage /></PadreProvider></AppRouterContext.Provider>); });
    // En MOCK, PadreContext carga además el perfil simulado del apoderado (250 ms).
    await wait(500);
    let out = rendered();
    assert.match(out, /Resumen General/);
    assert.match(out, /Ana 5° Grado/);
    assert.match(out, /Bimestre 3 publicado el 09\/10\/2026/);
    assert.equal(renderer.root.findByProps({ 'aria-label': 'Valores del gráfico' }).findAllByType('li').length, 3);
    assert.match(out, /Incidencias recientes/);
    assert.match(out, /Discusión con un compañero durante el recreo\./);
    assert.doesNotMatch(out, /No se pudo|No se pudieron/);

    // Luis: un curso sin ninguna nota en el I Bimestre → «—» en la tabla y sin afectar al promedio.
    await act(async () => { ctx.setSelectedHijoId('58'); });
    await wait(200);
    await act(async () => { renderer.root.findAll(n => n.type === 'button' && n.props.role === 'tab' && text(n) === 'Calificaciones')[0].props.onClick(); });
    out = rendered();
    const rows = renderer.root.findByProps({ 'aria-label': 'Notas por curso y bimestre' }).findAllByType('tbody')[0].findAllByType('tr').map(tr => tr.findAllByType('td').map(text));
    assert.ok(rows.some(cells => cells.includes('—')), 'curso sin nota');
    assert.match(out, /Bimestre 1/);

    // Sofía: sin libretas publicadas.
    await act(async () => { ctx.setSelectedHijoId('61'); });
    await wait(200);
    assert.match(rendered(), /Aún no hay libretas publicadas/);
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
    if (saved.mode === undefined) delete process.env.NEXT_PUBLIC_APP_MODE; else process.env.NEXT_PUBLIC_APP_MODE = saved.mode;
    process.env.NEXT_PUBLIC_USE_MOCKS = saved.mocks;
  }
});
