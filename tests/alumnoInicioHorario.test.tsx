import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import axios, { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import httpClient from '../src/services/httpClient';
import { AuthContext } from '../src/contexts/AuthContext';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { StudentProfileProvider } from '../src/components/alumno/StudentProfileContext';
import AlumnoLayout from '../src/app/alumno/layout';
import VistaPrincipalAlumno from '../feature/alumno/vistas/principal/vistaPrincipalAlumno';
import VistaHorarioAlumno from '../feature/alumno/vistas/horario/vistaHorarioAlumno';

// FRONT #171 y #172: inicio y horario del alumno con los endpoints /v1/student/*. Datos ficticios; sin red.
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

interface Backend { requests: string[] }

async function withBackend<T>(override: Override, run: (backend: Backend) => Promise<T>): Promise<T> {
  const original = httpClient.defaults.adapter;
  const saved = (['window', 'localStorage', 'self'] as const).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const mock = createMockAdapter({ latencyMs: 0, store: createMockStore(() => NOW), warn: () => {} }) as AxiosAdapter;
  const login = await axios.create({ baseURL: 'http://localhost:8080/api', adapter: mock }).post('/v1/auth/login', { email: 'alumno@demo.local', password: 'cualquier-clave' });
  const token = (login.data as { token: string }).token;
  const storage = { getItem: (k: string) => (k === 'token' ? token : null), setItem() {}, removeItem() {}, clear() {} };
  const requests: string[] = [];
  httpClient.defaults.adapter = async config => { requests.push(String(config.url)); return override(config) ?? mock(config); };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage: storage, location: { href: 'http://localhost:3000/alumno' } }) });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  const originalError = console.error;
  console.error = () => {};
  try {
    return await run({ requests });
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
const retryButtons = (r: ReactTestRenderer) => r.root.findAll(n => n.type === 'button' && text(n) === 'Reintentar');
const counts = (requests: string[], url: string) => requests.filter(r => r === url).length;

const TECHNICAL = /\b(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|PRESENTE|TARDANZA|INASISTENCIA|SECONDARY|PRIMARY|STUDENT_NOT|REPORT_NOT|VALIDATION_ERROR|undefined|null|NaN|\[object)\b|\d{4}-\d{2}-\d{2}T/;
const NO_SCHEDULE = 'Tu sección aún no tiene horario publicado';

// ---- inicio ----

test('inicio: perfil, indicadores, gráfico y clases de hoy con los datos del fixture; cada endpoint se pide una vez', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Resumen Académico/);
      assert.match(screen, /Ana Arias Demo/);
      assert.doesNotMatch(screen, /Año Académico Año/);
      assert.match(screen, /5\.° de Primaria · Sección A/);
      assert.match(screen, /Matrícula activa/);
      assert.match(screen, /Última libreta publicada/);
      assert.match(screen, /III Bimestre/);
      assert.match(screen, /Asistencia del mes/);
      assert.match(screen, /\d+ de \d+ sesiones/);
      assert.match(screen, /inasistencias? sin justificar · \d+ tardanzas?/);
      assert.match(screen, /Clase actual o siguiente/);
      assert.match(screen, /En curso · \d{2}:\d{2} – \d{2}:\d{2}/);
      assert.match(screen, /\d+ Cursos/);
      assert.match(screen, /Clases de hoy/);
      assert.match(screen, /Ver horario y calendario completo/);
      assert.doesNotMatch(screen, /Rodrigo|Mendoza|%|ciclo previo|pendientes esta semana|Regular|▾|Prioritario|Todos en estado regular/);
      assert.doesNotMatch(screen, TECHNICAL);
      assert.equal(r.root.findAll(n => n.props.role === 'alert').length, 0);
      for (const url of ['/v1/student/me', '/v1/student/schedule', '/v1/student/attendance', '/v1/student/bimesters/published', '/v1/student/bimesters/13/report', '/v1/student/section-courses']) {
        assert.equal(counts(requests, url), 1, url);
      }
      assert.ok(requests.every(url => url.startsWith('/v1/student/')));
      assert.ok(!requests.some(url => /\/57\b|studentId/.test(url)), 'ninguna ruta lleva el id del alumno');
    } finally { await unmount(r); }
  });
});

test('inicio: la asistencia pide del día 1 del mes a hoy en Lima', async () => {
  const ranges: Array<{ from?: string; to?: string }> = [];
  await withBackend(config => { if (config.url === '/v1/student/attendance') ranges.push(config.params as { from?: string; to?: string }); return null; }, async () => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try { assert.deepEqual(ranges, [{ from: '2026-11-01', to: '2026-11-23' }]); } finally { await unmount(r); }
  });
});

test('inicio: si falla una consulta solo esa tarjeta muestra el error con Reintentar y las demás siguen; reintentar la recupera', async () => {
  let failing = true;
  await withBackend(config => (failing && config.url === '/v1/student/attendance' ? reply(config, { error: 'x', message: 'detalle interno del servidor' }, 500) : null), async ({ requests }) => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.equal(retryButtons(r).length, 1);
      assert.match(screen, /No se pudo cargar tu asistencia\. Intenta nuevamente\./);
      assert.doesNotMatch(screen, /detalle interno|500/);
      assert.match(screen, /III Bimestre/);
      assert.match(screen, /\d+ Cursos/);
      failing = false;
      await act(async () => { retryButtons(r)[0].props.onClick(); });
      await settle();
      assert.equal(retryButtons(r).length, 0);
      assert.match(text(r.root), /\d+ de \d+ sesiones/);
      assert.equal(counts(requests, '/v1/student/attendance'), 2);
      assert.equal(counts(requests, '/v1/student/schedule'), 1, 'reintentar no repite las otras consultas');
    } finally { await unmount(r); }
  });
});

test('inicio: libreta no publicada (409) deja el error en las tarjetas de libreta y no rompe el resto', async () => {
  await withBackend(config => (config.url === '/v1/student/bimesters/13/report' ? reply(config, { error: 'Conflict', message: 'texto del servidor', code: 'REPORT_NOT_PUBLISHED' }, 409) : null), async () => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Tu libreta todavía no está publicada\./);
      assert.doesNotMatch(screen, /texto del servidor|REPORT_NOT_PUBLISHED/);
      assert.match(screen, /\d+ de \d+ sesiones/);
    } finally { await unmount(r); }
  });
});

test('inicio vacío: sin libretas, sin horario y sin sesiones en el mes', async () => {
  await withBackend(config => {
    if (config.url === '/v1/student/bimesters/published' || config.url === '/v1/student/schedule' || config.url === '/v1/student/section-courses') return reply(config, []);
    if (config.url === '/v1/student/attendance') {
      const { from, to } = config.params as { from: string; to: string };
      return reply(config, { studentId: 57, from, to, summary: { total: 0, present: 0, late: 0, absent: 0 }, records: [] });
    }
    return null;
  }, async ({ requests }) => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Sin libretas publicadas/);
      assert.match(screen, new RegExp(NO_SCHEDULE));
      assert.match(screen, /Sin sesiones/);
      assert.match(screen, /0 Cursos/);
      assert.doesNotMatch(screen, TECHNICAL);
      assert.equal(counts(requests, '/v1/student/bimesters/13/report'), 0, 'sin libretas no se pide ninguna libreta');
    } finally { await unmount(r); }
  });
});

test('inicio 403: «Tu cuenta no tiene acceso al portal del estudiante» sin el texto del servidor', async () => {
  await withBackend(config => (config.url === '/v1/student/schedule' ? reply(config, { error: 'Forbidden', message: 'Access Denied interno' }, 403) : null), async () => {
    const r = await mountView(<VistaPrincipalAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Tu cuenta no tiene acceso al portal del estudiante\./);
      assert.doesNotMatch(screen, /Access Denied|403/);
    } finally { await unmount(r); }
  });
});

for (const code of ['STUDENT_NOT_ENROLLED', 'STUDENT_NOT_FOUND'] as const) {
  test(`${code} en el perfil: ambas vistas muestran solo «sin matrícula», sin Reintentar y sin pedir otros endpoints`, async () => {
    for (const view of [<VistaPrincipalAlumno key="home" clock={clock} />, <VistaHorarioAlumno key="schedule" clock={clock} />]) {
      await withBackend(config => (config.url === '/v1/student/me' ? reply(config, { error: 'Not Found', message: 'detalle interno', code }, 404) : null), async ({ requests }) => {
        const r = await mountView(view);
        try {
          const screen = text(r.root);
          assert.match(screen, /No tienes una matrícula activa/);
          assert.equal(retryButtons(r).length, 0);
          assert.doesNotMatch(screen, /detalle interno|Resumen Académico|Horario Semanal|Matrícula activa\b(?!\.)/);
          assert.deepEqual(requests, ['/v1/student/me']);
        } finally { await unmount(r); }
      });
    }
  });
}

// ---- horario ----

test('horario: grilla de lunes a viernes, turno, próxima clase y siguientes clases con el fixture', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const r = await mountView(<VistaHorarioAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /Horario Semanal de Clases/);
      assert.match(screen, /Distribución horaria para 5\.° de Primaria · Sección A/);
      assert.match(screen, /Horario oficial · 5\.° de Primaria · Sección A/);
      assert.match(screen, /Periodo/);
      assert.match(screen, /Horario \d{2}:\d{2} – \d{2}:\d{2}/);
      for (const day of ['Lun', 'Mar', 'Mié', 'Jue', 'Vie']) assert.match(screen, new RegExp(day));
      assert.match(screen, /Próxima Clase/);
      assert.match(screen, /En curso/);
      assert.match(screen, /Siguientes Clases/);
      assert.doesNotMatch(screen, /Semana Lectiva|Segundo Semestre|Primer Semestre|RECESO|Materiales Requeridos|B-204|Sábado|Prof\. Elena Valdivia/);
      assert.doesNotMatch(screen, TECHNICAL);
      assert.equal(r.root.findAll(n => typeof n.props.className === 'string' && n.props.className.includes('cursor-pointer')).length, 0);
      assert.equal(r.root.findAll(n => n.type === 'select').length, 0);
      assert.deepEqual([...new Set(requests)].sort(), ['/v1/student/me', '/v1/student/schedule']);
    } finally { await unmount(r); }
  });
});

test('horario: celdas vacías con «—», docente nulo con «Sin docente asignado» y aula nula sin fila de aula', async () => {
  const blocks = [
    { id: 1, sectionCourseId: 5, sectionId: 10, courseId: 3, courseName: 'Arte', teacherId: null, teacherName: null, day: 'LUNES', startTime: '09:30', endTime: '10:30', classroom: null },
    { id: 2, sectionCourseId: 6, sectionId: 10, courseId: 4, courseName: 'Música', teacherId: null, teacherName: null, day: 'MARTES', startTime: '11:00', endTime: '12:00', classroom: 'Aula 7' },
  ];
  await withBackend(config => (config.url === '/v1/student/schedule' ? reply(config, blocks) : null), async () => {
    const r = await mountView(<VistaHorarioAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, /—/);
      assert.match(screen, /Arte/);
      assert.match(screen, /Sin docente asignado/);
      assert.match(screen, /Horario 09:30 – 12:00/);
      assert.match(screen, /En curso/);
      assert.match(screen, /No hay más clases hoy/);
      assert.doesNotMatch(screen, /Aula 7/, 'el aula solo se muestra en la clase destacada');
      assert.doesNotMatch(screen, /null|undefined/);
    } finally { await unmount(r); }
  });
});

test('horario: sin bloques muestra «Tu sección aún no tiene horario publicado»', async () => {
  await withBackend(config => (config.url === '/v1/student/schedule' ? reply(config, []) : null), async () => {
    const r = await mountView(<VistaHorarioAlumno clock={clock} />);
    try {
      const screen = text(r.root);
      assert.match(screen, new RegExp(NO_SCHEDULE));
      assert.match(screen, /Sin horario/);
      assert.doesNotMatch(screen, /Próxima Clase/);
    } finally { await unmount(r); }
  });
});

test('horario: error con Reintentar y mensaje propio; 403 con su mensaje', async () => {
  let status: 500 | 403 | 200 = 500;
  await withBackend(config => (status !== 200 && config.url === '/v1/student/schedule' ? reply(config, { error: 'x', message: 'detalle interno' }, status) : null), async () => {
    const r = await mountView(<VistaHorarioAlumno clock={clock} />);
    try {
      assert.match(text(r.root), /No se pudo cargar tu horario\. Intenta nuevamente\./);
      assert.doesNotMatch(text(r.root), /detalle interno/);
      assert.equal(retryButtons(r).length, 1);
      status = 403;
      await act(async () => { retryButtons(r)[0].props.onClick(); });
      await settle();
      assert.match(text(r.root), /Tu cuenta no tiene acceso al portal del estudiante\./);
      status = 200;
      await act(async () => { retryButtons(r)[0].props.onClick(); });
      await settle();
      assert.match(text(r.root), /Horario Semanal de Clases/);
      assert.equal(retryButtons(r).length, 0);
    } finally { await unmount(r); }
  });
});

// ---- aviso de módulo en construcción ----

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as AppRouterInstance;
const studentSession = {
  token: 'synthetic-token', role: 'ESTUDIANTE', status: 'authenticated', sessionValid: true, passwordChangeRequired: false,
  login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
} as unknown as React.ContextType<typeof AuthContext>;
const notices = (r: ReactTestRenderer) => r.root.findAll(n => n.props.role === 'status' && typeof n.type === 'string' && text(n).startsWith('Módulo en construcción'));

test('aviso «Módulo en construcción»: ausente en /alumno, horario, asistencia, calificaciones y mensajes; ausente también en materiales; presente en una ruta sin registrar', async () => {
  const expected: Array<[string, number]> = [
    ['/alumno', 0], ['/alumno/', 0], ['/alumno/horario', 0], ['/alumno/horario/', 0], ['/alumno/horario-x', 1], ['/alumno/horario/x', 1],
    ['/alumno/calificaciones', 0], ['/alumno/calificaciones/', 0], ['/alumno/asistencia', 0], ['/alumno/materiales', 0], ['/alumno/materiales/301', 0], ['/alumno/materiales-x', 1], ['/alumno/mensajes', 0], ['/alumno/mensajes/', 0],
  ];
  for (const [pathname, count] of expected) {
    await withBackend(() => null, async () => {
      const r = await mount(
        <AppRouterContext.Provider value={router}><PathnameContext.Provider value={pathname}>
          <AuthContext.Provider value={studentSession}><AlumnoLayout><p>Contenido</p></AlumnoLayout></AuthContext.Provider>
        </PathnameContext.Provider></AppRouterContext.Provider>,
      );
      try {
        assert.equal(notices(r).length, count, pathname);
        assert.match(text(r.root), /Contenido/);
      } finally { await unmount(r); }
    });
  }
});

// ---- error del perfil (/me) ----

test('perfil: un fallo de /me muestra el error con Reintentar y mensaje propio; reintentar recupera la vista', async () => {
  let status = 500;
  await withBackend(config => (status !== 200 && config.url === '/v1/student/me' ? reply(config, { error: 'x', message: 'detalle interno' }, status) : null), async ({ requests }) => {
    const r = await mountView(<VistaHorarioAlumno clock={clock} />);
    try {
      assert.match(text(r.root), /No se pudo cargar tu perfil de estudiante\. Intenta nuevamente\./);
      assert.doesNotMatch(text(r.root), /detalle interno/);
      assert.equal(retryButtons(r).length, 1);
      assert.deepEqual(requests, ['/v1/student/me']);
      status = 403;
      await act(async () => { retryButtons(r)[0].props.onClick(); });
      await settle();
      assert.match(text(r.root), /Tu cuenta no tiene acceso al portal del estudiante\./);
      status = 200;
      await act(async () => { retryButtons(r)[0].props.onClick(); });
      await settle();
      await settle();
      assert.match(text(r.root), /Horario Semanal de Clases/);
      assert.equal(counts(requests, '/v1/student/me'), 3);
    } finally { await unmount(r); }
  });
});

test('tooltip del gráfico: la nota se formatea como la libreta del apoderado (coma y sin redondear 10,95 a 11,0)', async () => {
  const { formatReportGrade } = await import('../src/services/padres/guardianReportService');
  assert.equal(formatReportGrade(10.95), '10,95');
  assert.equal(formatReportGrade(14), '14');
});
