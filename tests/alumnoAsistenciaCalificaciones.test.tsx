import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import axios, { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { StudentProfileProvider } from '../src/components/alumno/StudentProfileContext';
import VistaAsistenciaAlumno from '../feature/alumno/vistas/asistencia/vistaAsistenciaAlumno';
import VistaCalificacionesAlumno from '../feature/alumno/vistas/calificaciones/vistaCalificacionesAlumno';

// FRONT #173 y #174: asistencia y calificaciones del alumno con los endpoints /v1/student/*. Datos ficticios; sin red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
process.env.NEXT_PUBLIC_USE_MOCKS = 'false';

/** Lunes 23 de noviembre de 2026, 10:00 en Lima (15:00 UTC). */
const NOW = new Date('2026-11-23T15:00:00Z');
const clock = () => NOW;
const text = (n: ReactTestInstance): string => n.children.map(c => (typeof c === 'string' ? c : text(c))).join('');
const reply = (config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse => {
  const response = { data, status, statusText: '', headers: {}, config } as AxiosResponse;
  if (status >= 400) throw new AxiosError('Request failed', String(status), config, null, response);
  return response;
};
type Override = (config: InternalAxiosRequestConfig) => AxiosResponse | null;
interface Backend { requests: string[]; ranges: Array<{ from: string; to: string }> }

async function withBackend<T>(override: Override, run: (backend: Backend) => Promise<T>): Promise<T> {
  const original = httpClient.defaults.adapter;
  const saved = (['window', 'localStorage', 'self', 'document'] as const).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const mock = createMockAdapter({ latencyMs: 0, store: createMockStore(() => NOW), warn: () => {} }) as AxiosAdapter;
  const login = await axios.create({ baseURL: 'http://localhost:8080/api', adapter: mock }).post('/v1/auth/login', { email: 'alumno@demo.local', password: 'cualquier-clave' });
  const token = (login.data as { token: string }).token;
  const storage = { getItem: (k: string) => (k === 'token' ? token : null), setItem() {}, removeItem() {}, clear() {} };
  const requests: string[] = [];
  const ranges: Array<{ from: string; to: string }> = [];
  httpClient.defaults.adapter = async config => {
    requests.push(String(config.url));
    if (config.url === '/v1/student/attendance') ranges.push(config.params as { from: string; to: string });
    return override(config) ?? mock(config);
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage: storage, location: { href: 'http://localhost:3000/alumno' } }) });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  const originalError = console.error;
  console.error = () => {};
  try {
    return await run({ requests, ranges });
  } finally {
    console.error = originalError;
    httpClient.defaults.adapter = original;
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
  }
}

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
async function mount(element: React.ReactElement): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); });
  await settle();
  await settle();
  return renderer;
}
const mountView = (view: React.ReactElement) => mount(<StudentProfileProvider>{view}</StudentProfileProvider>);
const unmount = (r: ReactTestRenderer) => act(async () => { r.unmount(); });
const buttons = (r: ReactTestRenderer, label: string) => r.root.findAll(n => n.type === 'button' && (text(n) === label || n.props['aria-label'] === label));
const retryButtons = (r: ReactTestRenderer) => buttons(r, 'Reintentar');
const counts = (requests: string[], url: string) => requests.filter(u => u === url).length;
const click = async (node: ReactTestInstance) => { await act(async () => { node.props.onClick(); }); await settle(); };
const alerts = (r: ReactTestRenderer) => r.root.findAll(n => n.props.role === 'alert' && typeof n.type === 'string').map(text);

const TECHNICAL = /\b(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|PRESENTE|TARDANZA|INASISTENCIA|PENDIENTE|OBSERVADA|APROBADA|RECHAZADA|SECONDARY|PRIMARY|STUDENT_NOT|REPORT_NOT|VALIDATION_ERROR|undefined|null|NaN|\[object)\b|\d{4}-\d{2}-\d{2}/;

// ---- asistencia ----

const attendanceResponse = (config: InternalAxiosRequestConfig, records: unknown[]): AxiosResponse => {
  const { from, to } = config.params as { from: string; to: string };
  const list = records as Array<{ status: string }>;
  return reply(config, {
    studentId: 57, from, to,
    summary: { total: list.length, present: list.filter(r => r.status === 'PRESENTE').length, late: list.filter(r => r.status === 'TARDANZA').length, absent: list.filter(r => r.status === 'INASISTENCIA').length },
    records,
  });
};
const record = (date: string, status: string, extra: Record<string, unknown> = {}) => ({
  date, courseName: 'Matemática', startTime: '08:00', endTime: '09:30', status, attendanceId: Number(date.replaceAll('-', '')), justified: false, justification: null, ...extra,
});

test('asistencia: pide del día 1 a hoy, muestra resumen, calendario, leyenda y no deja textos retirados', async () => {
  await withBackend(() => null, async ({ requests, ranges }) => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.deepEqual(ranges, [{ from: '2026-11-01', to: '2026-11-23' }]);
      assert.equal(counts(requests, '/v1/student/me'), 1);
      assert.match(screen, /Registro de Asistencia del Alumno/);
      assert.match(screen, /noviembre de 2026/);
      assert.match(screen, /Resumen de noviembre de 2026/);
      assert.match(screen, /\d+ de \d+ sesiones/);
      assert.match(screen, /Inasistencias/);
      assert.match(screen, /Presente.*Tardanza.*Inasistencia.*Justificada/);
      assert.match(screen, /\d+ sesion(es)?/);
      assert.doesNotMatch(screen, /%|85|biom|Huella|Supervisor|Control Biom|Septiembre 2026|Junio 2026|Se puede justificar|plazo/i);
      assert.doesNotMatch(screen, TECHNICAL);
      assert.equal(alerts(r).length, 0);
    } finally { await unmount(r); }
  });
});

test('asistencia: el recuadro de cada día lleva curso, horario, estado y justificación también en aria-label', async () => {
  await withBackend(config => (config.url === '/v1/student/attendance'
    ? attendanceResponse(config, [record('2026-11-04', 'INASISTENCIA', { justification: { id: 1, status: 'OBSERVADA' } })])
    : null), async () => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      const cell = r.root.find(n => typeof n.type === 'string' && String(n.props['aria-label'] ?? '').startsWith('miércoles, 4 de noviembre'));
      assert.equal(cell.props['aria-label'], 'miércoles, 4 de noviembre: Inasistencia, 1 sesión. Matemática 08:00–09:30, Inasistencia, Justificación observada');
      assert.equal(cell.props.tabIndex, 0);
      assert.match(text(cell), /1 sesión/);
      assert.match(text(cell), /Matemática 08:00–09:30, Inasistencia, Justificación observada/);
      const tooltip = cell.find(n => typeof n.props.className === 'string' && n.props.className.includes('group-focus-within:opacity-100'));
      assert.ok(tooltip.props.className.includes('group-hover:opacity-100'));
    } finally { await unmount(r); }
  });
});

test('asistencia: «‹» y «›» cambian de mes y piden su rango; «›» está deshabilitado en el mes actual y nunca se pide el futuro', async () => {
  await withBackend(() => null, async ({ ranges }) => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      assert.equal(buttons(r, 'Mes siguiente')[0].props.disabled, true);
      assert.equal(buttons(r, 'Mes anterior')[0].props.disabled, false);
      await click(buttons(r, 'Mes anterior')[0]);
      assert.match(text(r.root), /octubre de 2026/);
      assert.match(text(r.root), /Resumen de octubre de 2026/);
      assert.equal(buttons(r, 'Mes siguiente')[0].props.disabled, false);
      await click(buttons(r, 'Mes siguiente')[0]);
      assert.deepEqual(ranges, [
        { from: '2026-11-01', to: '2026-11-23' }, { from: '2026-10-01', to: '2026-10-31' }, { from: '2026-11-01', to: '2026-11-23' },
      ]);
      for (let i = 0; i < 12; i++) {
        const prev = buttons(r, 'Mes anterior')[0];
        if (prev.props.disabled) break;
        await click(prev);
      }
      assert.match(text(r.root), /enero de 2026/);
      assert.equal(buttons(r, 'Mes anterior')[0].props.disabled, true);
      assert.deepEqual(ranges.at(-1), { from: '2026-01-01', to: '2026-01-31' });
      assert.ok(ranges.every(range => range.to <= '2026-11-23' && range.from >= '2026-01-01'));
    } finally { await unmount(r); }
  });
});

test('asistencia: un mes sin sesiones dice «Sin sesiones registradas en {mes}» dentro de la tarjeta y conserva la navegación', async () => {
  await withBackend(config => (config.url === '/v1/student/attendance' ? attendanceResponse(config, []) : null), async () => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Sin sesiones registradas en noviembre de 2026/);
      assert.match(screen, /Resumen de noviembre de 2026/);
      assert.match(screen, /Sin sesiones/);
      assert.equal(buttons(r, 'Mes anterior').length, 1);
      assert.equal(buttons(r, 'Mes siguiente').length, 1);
      assert.equal(retryButtons(r).length, 0);
      await click(buttons(r, 'Mes anterior')[0]);
      assert.match(text(r.root), /Sin sesiones registradas en octubre de 2026/);
    } finally { await unmount(r); }
  });
});

test('asistencia: el filtro «Justificadas» deja las sesiones justificadas (datos sintéticos); sin resultados ofrece «Ver todas las marcaciones»', async () => {
  const withJustified = (config: InternalAxiosRequestConfig) => attendanceResponse(config, [
    record('2026-11-03', 'PRESENTE'),
    record('2026-11-04', 'INASISTENCIA', { justified: true, justification: { id: 1, status: 'APROBADA' } }),
    record('2026-11-05', 'TARDANZA'),
  ]);
  await withBackend(config => (config.url === '/v1/student/attendance' ? withJustified(config) : null), async ({ requests }) => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      const select = r.root.find(n => n.type === 'select');
      const days = () => r.root.findAll(n => typeof n.type === 'string' && /^[a-zé]+, \d+ de noviembre: (Presente|Tardanza|Inasistencia|Justificada),/.test(String(n.props['aria-label'] ?? '')));
      assert.equal(days().length, 3);
      await act(async () => { select.props.onChange({ target: { value: 'justified' } }); });
      assert.deepEqual(days().map(d => String(d.props['aria-label']).split(':')[1].trim().split(',')[0]), ['Justificada']);
      assert.match(text(r.root), /1 de 3 sesiones/, 'el resumen sigue siendo el del mes completo');
      assert.equal(counts(requests, '/v1/student/attendance'), 1, 'filtrar no vuelve a pedir');
    } finally { await unmount(r); }
  });
  await withBackend(config => (config.url === '/v1/student/attendance' ? attendanceResponse(config, [record('2026-11-03', 'PRESENTE')]) : null), async () => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      await act(async () => { r.root.find(n => n.type === 'select').props.onChange({ target: { value: 'justified' } }); });
      assert.match(text(r.root), /No hay marcaciones para este filtro/);
      assert.equal(buttons(r, 'Mes anterior').length, 1, 'la navegación sigue visible');
      await click(buttons(r, 'Ver todas las marcaciones')[0]);
      assert.doesNotMatch(text(r.root), /No hay marcaciones para este filtro/);
      assert.equal(r.root.find(n => n.type === 'select').props.value, 'all');
    } finally { await unmount(r); }
  });
});

test('asistencia: error con Reintentar y mensaje propio; reintentar recupera', async () => {
  let failing = true;
  await withBackend(config => (failing && config.url === '/v1/student/attendance' ? reply(config, { error: 'x', message: 'detalle interno del servidor' }, 500) : null), async ({ requests }) => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      assert.equal(retryButtons(r).length, 1);
      assert.match(text(r.root), /No se pudo cargar tu asistencia\. Intenta nuevamente\./);
      assert.doesNotMatch(text(r.root), /detalle interno|500/);
      failing = false;
      await click(retryButtons(r)[0]);
      assert.equal(retryButtons(r).length, 0);
      assert.match(text(r.root), /\d+ de \d+ sesiones/);
      assert.equal(counts(requests, '/v1/student/attendance'), 2);
    } finally { await unmount(r); }
  });
});

test('asistencia 403: «Tu cuenta no tiene acceso…» sin el texto del servidor', async () => {
  await withBackend(config => (config.url === '/v1/student/attendance' ? reply(config, { error: 'Forbidden', message: 'Access Denied interno' }, 403) : null), async () => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      assert.match(text(r.root), /Tu cuenta no tiene acceso al portal del estudiante\./);
      assert.doesNotMatch(text(r.root), /Access Denied|403/);
    } finally { await unmount(r); }
  });
});

test('asistencia sin matrícula: «No tienes una matrícula activa» y ninguna otra consulta', async () => {
  await withBackend(config => (config.url === '/v1/student/me' ? reply(config, { error: 'Not Found', message: 'detalle', code: 'STUDENT_NOT_ENROLLED' }, 404) : null), async ({ requests }) => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      assert.match(text(r.root), /No tienes una matrícula activa/);
      assert.deepEqual(requests, ['/v1/student/me']);
    } finally { await unmount(r); }
  });
});

// ---- calificaciones ----

test('calificaciones: selector «{bimestre} · {periodo}», tabla con criterios, área y final, resumen por área y botón de PDF', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Registro de calificaciones del alumno/);
      assert.match(screen, /Bimestre publicado/);
      assert.match(screen, /III Bimestre · /);
      assert.match(screen, /Publicada el \d{2}\/\d{2}\/\d{4}/);
      for (const heading of ['Curso', 'Área', 'Criterios', 'Final']) assert.ok(screen.includes(heading), heading);
      assert.match(screen, /Resumen por área/);
      assert.match(screen, /Descargar PDF/);
      assert.doesNotMatch(screen, /Exámenes|Tareas|Participación|Promedio|Tendencia|Semestre|Prof\.|corte al/);
      assert.doesNotMatch(screen, TECHNICAL);
      assert.equal(alerts(r).length, 0);
      const selects = r.root.findAll(n => n.type === 'select');
      assert.equal(selects.length, 2);
      const labels = selects[0].findAll(n => n.type === 'option').map(text);
      assert.ok(labels.length > 0 && new Set(labels).size === labels.length);
      assert.equal(counts(requests, '/v1/student/bimesters/published'), 1);
      assert.equal(counts(requests, '/v1/student/bimesters/13/report'), 1);
      assert.ok(requests.every(url => url.startsWith('/v1/student/')));
    } finally { await unmount(r); }
  });
});

test('calificaciones: elegir otro curso filtra la tabla sin volver a pedir la libreta', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const rowsOf = () => r.root.findAll(n => n.type === 'tr').length;
      const before = rowsOf();
      const select = r.root.findAll(n => n.type === 'select')[1];
      const courses = select.findAll(n => n.type === 'option').map(text);
      assert.equal(courses[0], 'Todos los cursos');
      assert.ok(courses.length > 2);
      await act(async () => { select.props.onChange({ target: { value: courses[1] } }); });
      assert.equal(rowsOf(), 2, 'encabezado y un curso');
      assert.ok(before > 2);
      assert.equal(counts(requests, '/v1/student/bimesters/13/report'), 1);
    } finally { await unmount(r); }
  });
});

test('calificaciones: nota nula se ve «—» sin color y la desaprobatoria usa los tokens de acento', async () => {
  await withBackend(config => {
    if (config.url !== '/v1/student/bimesters/13/report') return null;
    return reply(config, {
      student: { id: 57, code: 'C26000057', fullName: 'Ana Arias Demo' }, section: { id: 10, name: 'A', grade: 5, level: 'PRIMARY' },
      period: { id: 1, name: 'Año Escolar 2026' }, bimester: { id: 13, number: 3, name: 'III Bimestre' },
      courses: [
        { name: 'Matemática', areaName: 'Matemática', criteria: [{ name: 'Resuelve problemas', grade: 10.5 }], grade: 10.5 },
        { name: 'Inglés', areaName: 'Comunicación', criteria: [{ name: 'Se comunica', grade: null }], grade: null },
        { name: 'Historia', areaName: 'Personal Social', criteria: [{ name: 'Construye', grade: 15 }], grade: 15 },
      ],
      areas: [{ name: 'Matemática', grade: 10.5 }], publishedAt: '2026-10-09T10:00:00-05:00', revision: 1,
    });
  }, async () => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const pills = r.root.findAll(n => n.type === 'span' && n.props['data-failing'] === 'true' && typeof n.props.className === 'string' && n.props.className.includes('rounded-full'));
      assert.deepEqual(pills.map(text), ['10,50']);
      assert.ok(pills[0].props.className.includes('bg-accent-soft text-accent'));
      const dash = r.root.findAll(n => n.type === 'span' && text(n) === '—' && !String(n.props.className).includes('rounded-full'));
      assert.ok(dash.length >= 2, 'criterio y final sin nota');
      assert.ok(text(r.root).includes('Publicada el 09/10/2026'));
    } finally { await unmount(r); }
  });
});

test('calificaciones sin libretas: «Sin libretas publicadas» y no se pide ninguna libreta', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/published' ? reply(config, []) : null), async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      assert.match(text(r.root), /Sin libretas publicadas/);
      assert.equal(buttons(r, 'Descargar PDF').length, 0);
      assert.equal(requests.filter(u => u.endsWith('/report')).length, 0);
    } finally { await unmount(r); }
  });
});

test('calificaciones: error de la lista con Reintentar; error de la libreta con Reintentar sin perder el selector', async () => {
  let listFails = true;
  let reportFails = true;
  await withBackend(config => {
    if (listFails && config.url === '/v1/student/bimesters/published') return reply(config, { error: 'x', message: 'detalle interno' }, 500);
    if (reportFails && config.url === '/v1/student/bimesters/13/report') return reply(config, { error: 'x', message: 'detalle interno' }, 500);
    return null;
  }, async () => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      assert.match(text(r.root), /No se pudieron cargar tus libretas publicadas\. Intenta nuevamente\./);
      assert.equal(retryButtons(r).length, 1);
      listFails = false;
      await click(retryButtons(r)[0]);
      assert.match(text(r.root), /No se pudo cargar tu libreta\. Intenta nuevamente\./);
      assert.equal(r.root.findAll(n => n.type === 'select').length, 2);
      assert.doesNotMatch(text(r.root), /detalle interno|500/);
      reportFails = false;
      await click(retryButtons(r)[0]);
      assert.equal(retryButtons(r).length, 0);
      assert.match(text(r.root), /Resumen por área/);
    } finally { await unmount(r); }
  });
});

test('calificaciones 409: aviso «no disponible», la lista se recarga una sola vez y el segundo fallo muestra el error', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/13/report'
    ? reply(config, { error: 'Conflict', message: 'texto del servidor', code: 'REPORT_NOT_PUBLISHED' }, 409) : null), async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Esta libreta ya no está disponible/);
      assert.match(screen, /Tu libreta todavía no está publicada\./);
      assert.doesNotMatch(screen, /texto del servidor|REPORT_NOT_PUBLISHED|409/);
      assert.equal(counts(requests, '/v1/student/bimesters/published'), 2, 'la lista se recarga una sola vez');
      assert.equal(counts(requests, '/v1/student/bimesters/13/report'), 2);
      assert.equal(retryButtons(r).length, 1);
    } finally { await unmount(r); }
  });
});

// ---- descarga del PDF ----

interface DownloadSpy { created: string[]; revoked: string[]; links: Array<{ href: string; download: string; clicked: boolean; removed: boolean }> }
function stubDownload(): { spy: DownloadSpy; restore: () => void } {
  const spy: DownloadSpy = { created: [], revoked: [], links: [] };
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (blob: Blob | MediaSource) => { assert.ok(blob instanceof Blob && blob.size > 0); const url = `blob:sintetico-${spy.created.length + 1}`; spy.created.push(url); return url; };
  URL.revokeObjectURL = (url: string) => { spy.revoked.push(url); };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => {
        const link = { href: '', download: '', style: {} as Record<string, string>, clicked: false, removed: false, click() { link.clicked = true; }, remove() { link.removed = true; } };
        spy.links.push(link);
        return link;
      },
      body: { appendChild() {} },
    },
  });
  return { spy, restore: () => { URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; } };
}

test('descarga: «Descargar PDF» pide el PDF, crea el enlace temporal con el nombre del archivo y libera el object URL', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const { spy, restore } = stubDownload();
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      await click(buttons(r, 'Descargar PDF')[0]);
      assert.equal(counts(requests, '/v1/student/bimesters/13/report.pdf'), 1);
      assert.deepEqual(spy.created, ['blob:sintetico-1']);
      assert.equal(spy.links.length, 1);
      assert.match(spy.links[0].download, /^libreta-[A-Za-z0-9_-]+-3\.pdf$/);
      assert.equal(spy.links[0].href, 'blob:sintetico-1');
      assert.ok(spy.links[0].clicked && spy.links[0].removed);
      assert.deepEqual(spy.revoked, ['blob:sintetico-1']);
      assert.equal(alerts(r).length, 0);
      assert.equal(buttons(r, 'Descargar PDF')[0].props.disabled, false);
    } finally { restore(); await unmount(r); }
  });
});

test('descarga: mientras se descarga el botón dice «Descargando…» y está deshabilitado', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const original = httpClient.defaults.adapter;
  await withBackend(() => null, async () => {
    const inner = httpClient.defaults.adapter as AxiosAdapter;
    httpClient.defaults.adapter = async config => { if (String(config.url).endsWith('report.pdf')) await gate; return inner(config); };
    const { restore } = stubDownload();
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      await act(async () => { buttons(r, 'Descargar PDF')[0].props.onClick(); });
      const busy = buttons(r, 'Descargando…')[0];
      assert.equal(busy.props.disabled, true);
      await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 60)); });
      assert.equal(buttons(r, 'Descargar PDF')[0].props.disabled, false);
    } finally { restore(); httpClient.defaults.adapter = original; await unmount(r); }
  });
});

test('descarga: un error del PDF muestra role="alert" propio junto al botón, sin texto del servidor ni descarga', async () => {
  await withBackend(config => (String(config.url).endsWith('report.pdf') ? reply(config, { error: 'x', message: 'detalle interno' }, 500) : null), async () => {
    const { spy, restore } = stubDownload();
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      await click(buttons(r, 'Descargar PDF')[0]);
      assert.deepEqual(alerts(r), ['No se pudo descargar tu libreta. Intenta nuevamente.']);
      assert.equal(spy.created.length, 0);
      assert.doesNotMatch(text(r.root), /detalle interno|500/);
      assert.equal(buttons(r, 'Descargar PDF')[0].props.disabled, false);
    } finally { restore(); await unmount(r); }
  });
});

test('descarga: un PDF no publicado (409) avisa «no disponible» y recarga la lista una sola vez', async () => {
  await withBackend(config => (String(config.url).endsWith('report.pdf')
    ? reply(config, { error: 'Conflict', message: 'texto del servidor', code: 'REPORT_NOT_PUBLISHED' }, 409) : null), async ({ requests }) => {
    const { spy, restore } = stubDownload();
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      await click(buttons(r, 'Descargar PDF')[0]);
      assert.match(text(r.root), /Esta libreta ya no está disponible/);
      assert.equal(counts(requests, '/v1/student/bimesters/published'), 2);
      assert.equal(spy.created.length, 0);
      await click(buttons(r, 'Descargar PDF')[0]);
      assert.equal(counts(requests, '/v1/student/bimesters/published'), 2, 'el segundo fallo no recarga otra vez');
      assert.deepEqual(alerts(r), ['Tu libreta todavía no está publicada.']);
    } finally { restore(); await unmount(r); }
  });
});

test('calificaciones: 403 y sin matrícula muestran mensajes propios sin pedir otras rutas', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/published' ? reply(config, { error: 'Forbidden', message: 'Access Denied interno' }, 403) : null), async () => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      assert.match(text(r.root), /Tu cuenta no tiene acceso al portal del estudiante\./);
      assert.doesNotMatch(text(r.root), /Access Denied|403/);
    } finally { await unmount(r); }
  });
  await withBackend(config => (config.url === '/v1/student/me' ? reply(config, { error: 'Not Found', message: 'detalle', code: 'STUDENT_NOT_FOUND' }, 404) : null), async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      assert.match(text(r.root), /No tienes una matrícula activa/);
      assert.deepEqual(requests, ['/v1/student/me']);
    } finally { await unmount(r); }
  });
});

// ---- correcciones del revisor ----

test('asistencia: mientras carga el mes el resumen no muestra «0 sesiones» ni «Sin sesiones» (esqueleto)', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withBackend(() => null, async () => {
    const inner = httpClient.defaults.adapter as AxiosAdapter;
    httpClient.defaults.adapter = async config => { if (config.url === '/v1/student/attendance') await gate; return inner(config); };
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      const loading = text(r.root);
      assert.match(loading, /Resumen de noviembre de 2026/);
      assert.doesNotMatch(loading, /0 sesiones|Sin sesiones|0 de 0/);
      await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 60)); });
      assert.match(text(r.root), /\d+ de \d+ sesiones/);
    } finally { release(); await unmount(r); }
  });
});

test('asistencia: el error de un mes se muestra dentro de la tarjeta, con Reintentar, conservando encabezado y navegación', async () => {
  let failing = false;
  await withBackend(config => (failing && config.url === '/v1/student/attendance' ? reply(config, { error: 'x', message: 'detalle interno' }, 500) : null), async () => {
    const r = await mountView(<VistaAsistenciaAlumno clock={clock} />);
    try {
      failing = true;
      await click(buttons(r, 'Mes anterior')[0]);
      const screen = text(r.root);
      assert.match(screen, /Registro de Asistencia del Alumno/);
      assert.match(screen, /octubre de 2026/);
      assert.match(screen, /No se pudo cargar tu asistencia\. Intenta nuevamente\./);
      assert.doesNotMatch(screen, /detalle interno|0 sesiones|Sin sesiones/);
      assert.equal(retryButtons(r).length, 1);
      assert.equal(buttons(r, 'Mes anterior').length, 1);
      assert.equal(buttons(r, 'Mes siguiente')[0].props.disabled, false);
      failing = false;
      await click(retryButtons(r)[0]);
      assert.equal(retryButtons(r).length, 0);
      assert.match(text(r.root), /Resumen de octubre de 2026/);
    } finally { await unmount(r); }
  });
});

const reportFor = (id: number, courses: unknown[], areas: unknown[]) => ({
  student: { id: 57, code: 'C26000057', fullName: 'Ana Arias Demo' }, section: { id: 10, name: 'A', grade: 5, level: 'PRIMARY' },
  period: { id: 1, name: 'Año Escolar 2026' }, bimester: { id, number: id - 10, name: `Bimestre ${id}` },
  courses, areas, publishedAt: '2026-10-09T10:00:00-05:00', revision: 1,
});
const pub = (id: number) => ({ bimesterId: id, number: id - 10, name: `Bimestre ${id}`, academicPeriodId: 1, academicPeriodName: 'Año Escolar 2026', publishedAt: '2026-10-09T10:00:00-05:00', revision: 1 });

test('calificaciones: curso sin criterios dice «Sin criterios» y una libreta sin áreas dice «Sin áreas registradas»', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/13/report'
    ? reply(config, reportFor(13, [{ name: 'Historia', areaName: 'Personal Social', criteria: [], grade: 15 }], [])) : null), async () => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Sin criterios/);
      assert.match(screen, /Sin áreas registradas/);
    } finally { await unmount(r); }
  });
});

test('descarga: cambiar de bimestre cancela la descarga en curso; al llegar el PDF no se crea object URL ni aparece alerta', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withBackend(config => {
    if (config.url === '/v1/student/bimesters/published') return reply(config, [pub(13), pub(12)]);
    if (config.url === '/v1/student/bimesters/13/report') return reply(config, reportFor(13, [{ name: 'Historia', areaName: 'Personal Social', criteria: [{ name: 'Construye', grade: 15 }], grade: 15 }], [{ name: 'Personal Social', grade: 15 }]));
    if (config.url === '/v1/student/bimesters/12/report') return reply(config, reportFor(12, [{ name: 'Inglés', areaName: 'Comunicación', criteria: [{ name: 'Se comunica', grade: 14 }], grade: 14 }], [{ name: 'Comunicación', grade: 14 }]));
    return null;
  }, async ({ requests }) => {
    const inner = httpClient.defaults.adapter as AxiosAdapter;
    httpClient.defaults.adapter = async config => { if (String(config.url).endsWith('report.pdf')) await gate; return inner(config); };
    const { spy, restore } = stubDownload();
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      await act(async () => { buttons(r, 'Descargar PDF')[0].props.onClick(); });
      assert.equal(buttons(r, 'Descargando…').length, 1);
      const select = r.root.findAll(n => n.type === 'select')[0];
      await act(async () => { select.props.onChange({ target: { value: 'Bimestre 12 · Año Escolar 2026' } }); });
      await settle();
      assert.match(text(r.root), /Inglés/);
      await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 60)); });
      assert.equal(spy.created.length, 0);
      assert.equal(spy.links.length, 0);
      assert.equal(alerts(r).length, 0);
    } finally { release(); restore(); await unmount(r); }
  });
});

test('calificaciones 401: «La sesión ha expirado» sin el texto del servidor', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/published' ? reply(config, { error: 'Unauthorized', message: 'token interno' }, 401) : null), async () => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      assert.match(text(r.root), /La sesión ha expirado\. Vuelve a iniciar sesión\./);
      assert.doesNotMatch(text(r.root), /token interno|401/);
    } finally { await unmount(r); }
  });
});

test('calificaciones 404 REPORT_NOT_FOUND: aviso «no disponible», una sola recarga y luego «Tu libreta no está disponible.»', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/13/report'
    ? reply(config, { error: 'Not Found', message: 'texto del servidor', code: 'REPORT_NOT_FOUND' }, 404) : null), async ({ requests }) => {
    const r = await mountView(<VistaCalificacionesAlumno />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Esta libreta ya no está disponible/);
      assert.match(screen, /Tu libreta no está disponible\./);
      assert.doesNotMatch(screen, /texto del servidor|REPORT_NOT_FOUND|404/);
      assert.equal(counts(requests, '/v1/student/bimesters/published'), 2);
      assert.equal(counts(requests, '/v1/student/bimesters/13/report'), 2);
    } finally { await unmount(r); }
  });
});
