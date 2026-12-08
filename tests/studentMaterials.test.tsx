import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import axios, { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { StudentProfileProvider } from '../src/components/alumno/StudentProfileContext';
import VistaMaterialesAlumno from '../feature/alumno/vistas/materiales/vistaMaterialesAlumno';
import { useStudentMaterialCourses, type StudentMaterialCourses } from '../src/hooks/useStudentMaterials';
import VistaDetalleMateriales from '../feature/alumno/vistas/materiales/vistaDetalleMateriales';
import {
  STUDENT_MATERIAL_UNAVAILABLE_MESSAGE, studentMaterialsErrorCode, studentMaterialsErrorMessage, studentMaterialsRequireReload, studentMaterialsService,
} from '../src/services/student/studentMaterialsService';
import { DOWNLOAD_POPUP_BLOCKED_MESSAGE } from '../src/lib/classMaterialsContract';
import {
  NO_MATERIAL_FILTER, fileCountLabel, filterMaterials, groupByMonth, toCourseCard, toMaterialRow, toMaterialRows,
} from '../src/adapters/studentMaterialsAdapter';
import { formatFileSize, materialFormatLabel } from '../src/lib/materialFormat';
import { rutaAlumnoMuestraAvisoSimulado, rutaAlumnoUsaBackend } from '../src/services/student/studentModules';
import type { ClassMaterial } from '../src/types/teacherMaterialsApi';

// FRONT #52 (parte alumno): materiales de clase del alumno con GET/POST /v1/student/section-courses/... (BACK #183).
// Datos ficticios; sin red: el adaptador simulado responde, y cada prueba puede sustituir una respuesta.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
process.env.NEXT_PUBLIC_USE_MOCKS = 'false';

const NOW = new Date('2026-11-23T15:00:00Z');
const PDF = 'application/pdf';
const SERVER_TEXT = 'TEXTO-DEL-SERVIDOR-NO-VISIBLE';
const text = (n: ReactTestInstance): string => n.children.map(c => (typeof c === 'string' ? c : text(c))).join('');
const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as AppRouterInstance;

function errorResponse(config: InternalAxiosRequestConfig, status: number, code?: string): AxiosError {
  const data = { error: 'x', message: SERVER_TEXT, ...(code ? { code } : {}) };
  return new AxiosError('Request failed', String(status), config, null, { data, status, statusText: '', headers: {}, config } as AxiosResponse);
}
const fail = (status: number, code?: string) => (config: InternalAxiosRequestConfig): never => { throw errorResponse(config, status, code); };
const okReply = (config: InternalAxiosRequestConfig, data: unknown): AxiosResponse => ({ data, status: 200, statusText: '', headers: {}, config });

/** Devuelve una respuesta propia, una promesa de ella o null para dejar pasar la petición al adaptador simulado. */
type Override = (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse | null> | null;
interface Backend { requests: string[]; window: EventTarget & { open?: unknown } }
const key = (config: InternalAxiosRequestConfig) => `${String(config.method).toUpperCase()} ${String(config.url)}`;

async function withBackend<T>(override: Override, run: (backend: Backend) => Promise<T>): Promise<T> {
  const original = httpClient.defaults.adapter;
  const saved = (['window', 'localStorage', 'self'] as const).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const mock = createMockAdapter({ latencyMs: 0, store: createMockStore(() => NOW), warn: () => {} }) as AxiosAdapter;
  const login = await axios.create({ baseURL: 'http://localhost:8080/api', adapter: mock }).post('/v1/auth/login', { email: 'alumno@demo.local', password: 'cualquier-clave' });
  const token = (login.data as { token: string }).token;
  const storage = { getItem: (k: string) => (k === 'token' ? token : null), setItem() {}, removeItem() {}, clear() {} };
  const requests: string[] = [];
  httpClient.defaults.adapter = async config => { requests.push(key(config)); return (await override(config)) ?? mock(config); };
  const win = Object.assign(new EventTarget(), { localStorage: storage, location: { href: 'http://localhost:3000/alumno' } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  const originalError = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => { logged.push(String(args[0])); };
  try {
    const result = await run({ requests, window: win as Backend["window"] });
    // Solo se toleran los errores de red esperados de las pruebas; nunca avisos de act ni de keys.
    assert.deepEqual(logged.filter(m => /act\(|unique "key"|not wrapped/.test(m)), []);
    return result;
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
  await act(async () => { renderer = create(<AppRouterContext.Provider value={router}><StudentProfileProvider>{element}</StudentProfileProvider></AppRouterContext.Provider>); });
  await settle();
  await settle();
  return renderer;
}
const unmount = (r: ReactTestRenderer) => act(async () => { r.unmount(); });
const buttons = (r: ReactTestRenderer, label: string) => r.root.findAll(n => n.type === 'button' && (text(n) === label || n.props['aria-label'] === label));
const count = (requests: string[], request: string) => requests.filter(x => x === request).length;
const materialsRequests = (requests: string[]) => requests.filter(x => x.includes('/materials'));
const TECHNICAL = /\b(PUBLICADO|RETIRADO|VALIDATION_ERROR|MATERIAL_|FILE_|undefined|null|NaN|\[object)\b|\d{4}-\d{2}-\d{2}T/;

function material(over: Partial<ClassMaterial> = {}): ClassMaterial {
  return {
    id: 9, sectionCourseId: 301, authorTeacherId: 201, authorTeacherName: 'Rosa Quispe Demo', title: 'Guía', description: null, status: 'PUBLICADO',
    createdAt: '2026-09-07T15:00:00Z', publishedAt: '2026-09-07T15:00:00Z', withdrawnAt: null, withdrawnByUserId: null, withdrawalReason: null,
    file: { originalName: 'guia.pdf', mimeType: PDF, sizeBytes: 2048 }, ...over,
  };
}

// ---- servicio ----

test('servicio: rutas exactas sin id del alumno, URL de descarga sin cuerpo', async () => {
  await withBackend(() => null, async ({ requests }) => {
    const list = await studentMaterialsService.list(301);
    assert.ok(list.length > 0 && list.every(m => m.status === 'PUBLICADO'));
    const { url } = await studentMaterialsService.downloadUrl(301, list[0].id);
    assert.match(url, /^https?:\/\//);
    assert.deepEqual(requests, ['GET /v1/student/section-courses/301/materials', `POST /v1/student/section-courses/301/materials/${list[0].id}/download-url`]);
    assert.ok(!requests.some(r => /\/57\b/.test(r)));
  });
});

test('servicio: ids no válidos no salen; sc distinto o mime no permitido se rechazan; RETIRADO se descarta', async () => {
  await withBackend(config => (key(config).endsWith('/301/materials') ? okReply(config, [material({ id: 1 }), material({ id: 2, status: 'RETIRADO', withdrawnAt: '2026-09-20T15:00:00Z', withdrawnByUserId: 5, withdrawalReason: 'Error' })]) : null), async ({ requests }) => {
    assert.deepEqual((await studentMaterialsService.list(301)).map(m => m.id), [1]);
    await assert.rejects(studentMaterialsService.list(0));
    await assert.rejects(studentMaterialsService.downloadUrl(301, -1));
    assert.equal(requests.length, 1);
  });
  await withBackend(config => okReply(config, [material({ sectionCourseId: 302 })]), async () => { await assert.rejects(studentMaterialsService.list(301)); });
  await withBackend(config => okReply(config, [material({ file: { originalName: 'x.exe', mimeType: 'application/x-msdownload', sizeBytes: 10 } })]), async () => { await assert.rejects(studentMaterialsService.list(301)); });
});

function axiosError(status: number | undefined, code?: string): unknown {
  const config = { url: '/x', headers: {} } as InternalAxiosRequestConfig;
  if (status === undefined) return new AxiosError('Network Error', 'ERR_NETWORK', config);
  return errorResponse(config, status, code);
}

test('mensajes: por código y estado, nunca el texto del servidor; requireReload', () => {
  const cases: Array<[number | undefined, string | undefined, 'list' | 'download', RegExp]> = [
    [401, undefined, 'list', /sesión ha expirado/], [403, undefined, 'download', /no tiene acceso/],
    [404, 'MATERIAL_CONTEXT_UNAVAILABLE', 'download', /ya no está disponible\. Se actualizó el listado/], [404, 'FILE_NOT_FOUND', 'download', /ya no está disponible\. Se actualizó el listado/],
    [404, undefined, 'download', /ya no está disponible/], [404, 'MATERIAL_CONTEXT_UNAVAILABLE', 'list', /curso ya no está disponible/],
    [503, 'FILE_STORAGE_UNAVAILABLE', 'download', /almacenamiento de archivos no está disponible/], [500, 'MATERIAL_INTERNAL_ERROR', 'list', /No se pudieron cargar/],
    [400, 'VALIDATION_ERROR', 'list', /no son válidos/], [undefined, undefined, 'list', /No se pudo conectar/], [500, undefined, 'download', /No se pudo descargar/],
  ];
  for (const [status, code, action, expected] of cases) {
    const message = studentMaterialsErrorMessage(axiosError(status, code), action);
    assert.match(message, expected, `${status} ${code} ${action}`);
    assert.ok(!message.includes(SERVER_TEXT));
  }
  assert.equal(studentMaterialsErrorMessage(new Error(SERVER_TEXT), 'list'), 'No se pudieron cargar los materiales. Intenta nuevamente.');
  assert.equal(studentMaterialsErrorMessage(axiosError(404, 'MATERIAL_CONTEXT_UNAVAILABLE'), 'download'), STUDENT_MATERIAL_UNAVAILABLE_MESSAGE);
  assert.equal(studentMaterialsErrorCode(axiosError(500, 'MATERIAL_CONTEXT_UNAVAILABLE')), null);
  assert.equal(studentMaterialsRequireReload(axiosError(404, 'MATERIAL_CONTEXT_UNAVAILABLE')), true);
  assert.equal(studentMaterialsRequireReload(axiosError(404, 'FILE_NOT_FOUND')), true);
  for (const [status, code] of [[503, 'FILE_STORAGE_UNAVAILABLE'], [401, undefined], [404, undefined], [500, 'MATERIAL_INTERNAL_ERROR']] as const) assert.equal(studentMaterialsRequireReload(axiosError(status, code)), false);
});

// ---- adapter y formato ----

test('formato: tamaños y etiquetas por tipo', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(245_760), '240.0 KB');
  assert.equal(formatFileSize(1_048_576), '1.0 MB');
  assert.equal(materialFormatLabel(PDF), 'PDF');
  assert.equal(materialFormatLabel('application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'Word');
  assert.equal(materialFormatLabel('application/vnd.openxmlformats-officedocument.presentationml.presentation'), 'PowerPoint');
});

test('adapter: material completo y con nulos, fechas de Lima', () => {
  const full = toMaterialRow(material({ title: 'Guía de fracciones', description: 'Resumen', publishedAt: '2026-10-01T03:00:00Z' }));
  assert.equal(full.title, 'Guía de fracciones');
  assert.equal(full.description, 'Resumen');
  assert.equal(full.fileName, 'guia.pdf');
  assert.equal(full.formatLabel, 'PDF');
  assert.equal(full.sizeLabel, '2.0 KB');
  assert.equal(full.author, 'Rosa Quispe Demo');
  // 03:00 UTC del 1 de octubre es el 30 de setiembre (según ICU es-PE: «Setiembre») a las 22:00 en Lima.
  assert.equal(full.monthKey, '2026-09');
  assert.equal(full.monthLabel, 'Setiembre de 2026');
  assert.match(full.publishedLabel, /30/);
  assert.equal(full.publishedIso, '2026-10-01T03:00:00.000Z');
  assert.doesNotMatch(full.publishedLabel, /T\d\d:/);

  const empty = toMaterialRow({ ...material(), title: '', description: '  ', authorTeacherName: null, publishedAt: 'no-es-fecha', file: null } as unknown as ClassMaterial);
  assert.equal(empty.title, 'Sin dato');
  assert.equal(empty.description, null);
  assert.equal(empty.author, 'Sin dato');
  assert.equal(empty.fileName, 'Sin dato');
  assert.equal(empty.formatLabel, 'Sin dato');
  assert.equal(empty.sizeLabel, 'Sin dato');
  assert.equal(empty.publishedLabel, 'Sin dato');
  assert.equal(empty.publishedIso, null);
  assert.equal(empty.monthLabel, 'Sin fecha');
});

test('adapter: tarjeta de curso, conteo, filtros y agrupación por mes', () => {
  const base = { sectionCourseId: 301, courseId: 101, code: 'MAT', name: 'Matemática', weeklyHours: 6, teacherId: 201, teacherName: 'Rosa Quispe Demo' };
  assert.deepEqual(toCourseCard(base), { sectionCourseId: 301, name: 'Matemática', teacherLabel: 'Rosa Quispe Demo' });
  assert.equal(toCourseCard({ ...base, teacherId: null, teacherName: null }).teacherLabel, 'Sin docente asignado');
  assert.equal(fileCountLabel(null), null);
  assert.equal(fileCountLabel(undefined), null);
  assert.equal(fileCountLabel(0), '0 archivos');
  assert.equal(fileCountLabel(1), '1 archivo');
  assert.equal(fileCountLabel(5), '5 archivos');

  const docx = { originalName: 'a.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sizeBytes: 100 };
  const rows = toMaterialRows([
    material({ id: 1, title: 'Lectura Crítica', publishedAt: '2026-09-07T15:00:00Z', file: docx }),
    material({ id: 2, title: 'Práctica', publishedAt: '2026-10-05T15:00:00Z' }),
    material({ id: 3, title: 'Guía', publishedAt: '2026-10-01T15:00:00Z' }),
  ]);
  assert.deepEqual(rows.map(r => r.key), [2, 3, 1]);
  assert.deepEqual(filterMaterials(rows, NO_MATERIAL_FILTER).map(r => r.key), [2, 3, 1]);
  assert.deepEqual(filterMaterials(rows, { format: 'Word', query: '' }).map(r => r.key), [1]);
  assert.deepEqual(filterMaterials(rows, { format: 'PDF', query: '' }).map(r => r.key), [2, 3]);
  assert.deepEqual(filterMaterials(rows, { format: 'Todos', query: ' practica ' }).map(r => r.key), [2]);
  assert.deepEqual(filterMaterials(rows, { format: 'PowerPoint', query: '' }), []);
  const groups = groupByMonth(rows);
  assert.deepEqual(groups.map(g => [g.monthLabel, g.rows.map(r => r.key)]), [['Octubre de 2026', [2, 3]], ['Setiembre de 2026', [1]]]);
});

// ---- registro de rutas ----

test('studentModules: ruta exacta, prefijo y ruta sin registrar conserva el aviso', () => {
  for (const path of ['/alumno', '/alumno/', '/alumno/horario', '/alumno/horario/', '/alumno/mensajes', '/alumno/materiales', '/alumno/materiales/', '/alumno/materiales/301']) {
    assert.equal(rutaAlumnoMuestraAvisoSimulado(path), false, path);
  }
  for (const path of ['/alumno/materiales-x', '/alumno/horario-x', '/alumno/horario/x', '/alumno/otra', '/alumno/otra/301', null, undefined, '/padre']) {
    assert.equal(rutaAlumnoMuestraAvisoSimulado(path), true, String(path));
  }
  assert.equal(rutaAlumnoUsaBackend('/alumno/materiales/301'), true);
  assert.equal(rutaAlumnoMuestraAvisoSimulado('/alumno/materiales', ['/alumno']), true);
});

// ---- lista de cursos ----

test('lista: las tarjetas salen antes que los conteos; luego 301→2, 302→1, 303→0', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withBackend(config => (key(config).endsWith('/301/materials') ? gate.then(() => null) : null), async () => {
    const r = await mount(<VistaMaterialesAlumno />);
    try {
      let body = text(r.root);
      for (const name of ['Matemática', 'Comunicación', 'Ciencia y Tecnología']) assert.match(body, new RegExp(name));
      assert.match(body, /Rosa Quispe Demo/);
      assert.match(body, /3 cursos/);
      // 302 y 303 ya respondieron; 301 sigue pendiente y no muestra insignia.
      assert.match(body, /1 archivo(?!s)/);
      assert.match(body, /0 archivos/);
      assert.doesNotMatch(body, /2 archivos/);
      assert.doesNotMatch(body, /Espacio|Biblioteca|Enlaces|semana/);
      release();
      await settle();
      body = text(r.root);
      assert.match(body, /2 archivos/);
      const hrefs = r.root.findAll(n => typeof n.props.href === 'string').map(n => n.props.href);
      assert.deepEqual([...new Set(hrefs)].filter(h => h.startsWith('/alumno/materiales/')).sort(), ['/alumno/materiales/301', '/alumno/materiales/302', '/alumno/materiales/303']);
      assert.doesNotMatch(body, TECHNICAL);
    } finally { release(); await unmount(r); }
  });
});

test('lista: un conteo fallido no rompe las demás y los conteos no se vuelven a pedir al re-renderizar', async () => {
  await withBackend(config => (key(config).endsWith('/302/materials') ? fail(500, 'MATERIAL_INTERNAL_ERROR')(config) : null), async ({ requests }) => {
    const r = await mount(<VistaMaterialesAlumno />);
    try {
      const body = text(r.root);
      assert.match(body, /2 archivos/);
      assert.match(body, /0 archivos/);
      assert.match(body, /Comunicación/);
      assert.equal(body.match(/archivos?/g)?.length, 2);
      await act(async () => { r.update(<AppRouterContext.Provider value={router}><StudentProfileProvider><VistaMaterialesAlumno /></StudentProfileProvider></AppRouterContext.Provider>); });
      await settle();
      for (const sc of [301, 302, 303]) assert.equal(count(requests, `GET /v1/student/section-courses/${sc}/materials`), 1, String(sc));
      assert.equal(count(requests, 'GET /v1/student/section-courses'), 1);
    } finally { await unmount(r); }
  });
});

test('lista: error con Reintentar vuelve a pedir los cursos y los conteos', async () => {
  let broken = true;
  await withBackend(config => (broken && key(config) === 'GET /v1/student/section-courses' ? fail(500)(config) : null), async ({ requests }) => {
    const r = await mount(<VistaMaterialesAlumno />);
    try {
      assert.match(text(r.root), /No pudimos cargar tus materiales/);
      assert.match(text(r.root), /No se pudieron cargar tus cursos/);
      assert.equal(materialsRequests(requests).length, 0);
      broken = false;
      await act(async () => { buttons(r, 'Reintentar')[0].props.onClick(); });
      await settle();
      assert.match(text(r.root), /Matemática/);
      assert.match(text(r.root), /2 archivos/);
    } finally { await unmount(r); }
  });
});

test('lista: 403 muestra el mensaje de acceso y 401 el de sesión, sin repetir al servidor', async () => {
  for (const [status, expected] of [[403, /no tiene acceso/], [401, /sesión ha expirado/]] as const) {
    await withBackend(config => (key(config) === 'GET /v1/student/section-courses' ? fail(status)(config) : null), async () => {
      const r = await mount(<VistaMaterialesAlumno />);
      try {
        assert.match(text(r.root), expected);
        assert.ok(!text(r.root).includes(SERVER_TEXT));
      } finally { await unmount(r); }
    });
  }
});

test('lista: sin cursos muestra el vacío', async () => {
  await withBackend(config => (key(config) === 'GET /v1/student/section-courses' ? okReply(config, []) : null), async () => {
    const r = await mount(<VistaMaterialesAlumno />);
    try { assert.match(text(r.root), /No tienes cursos asignados/); } finally { await unmount(r); }
  });
});

test('sin matrícula (404 del perfil): ni cursos ni materiales se piden, en lista y detalle', async () => {
  for (const view of [<VistaMaterialesAlumno key="a" />, <VistaDetalleMateriales key="b" sectionCourseId={301} />]) {
    await withBackend(config => (key(config) === 'GET /v1/student/me' ? fail(404, 'STUDENT_NOT_ENROLLED')(config) : null), async ({ requests }) => {
      const r = await mount(view);
      try {
        assert.match(text(r.root), /No tienes una matrícula activa/);
        assert.deepEqual(requests.filter(x => x.includes('/section-courses')), []);
      } finally { await unmount(r); }
    });
  }
});

// ---- detalle ----

test('detalle: curso ajeno o id no válido → «Curso no encontrado» sin pedir materiales', async () => {
  for (const id of [304, 999, null]) {
    await withBackend(() => null, async ({ requests }) => {
      const r = await mount(<VistaDetalleMateriales sectionCourseId={id} />);
      try {
        assert.match(text(r.root), /Curso no encontrado/, String(id));
        assert.equal(materialsRequests(requests).length, 0, String(id));
      } finally { await unmount(r); }
    });
  }
});

test('detalle: curso sin materiales (303) muestra el vacío del docente', async () => {
  await withBackend(() => null, async () => {
    const r = await mount(<VistaDetalleMateriales sectionCourseId={303} />);
    try {
      assert.match(text(r.root), /El docente aún no ha publicado materiales/);
      assert.match(text(r.root), /Ciencia y Tecnología/);
    } finally { await unmount(r); }
  });
});

test('detalle: solo publicados, agrupados por mes, sin datos técnicos', async () => {
  await withBackend(() => null, async () => {
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      const body = text(r.root);
      assert.match(body, /Matemática/);
      assert.match(body, /Rosa Quispe Demo/);
      assert.match(body, /Guía de fracciones/);
      assert.match(body, /Presentación de geometría/);
      assert.match(body, /PDF · 240\.0 KB/);
      assert.match(body, /PowerPoint · 1\.0 MB/);
      assert.match(body, /guia-fracciones\.pdf/);
      assert.match(body, /Resumen con ejemplos resueltos/);
      assert.match(body, /Setiembre de 2026/);
      assert.doesNotMatch(body, /Práctica anterior|Descarga completada|Módulo en construcción/);
      assert.doesNotMatch(body, TECHNICAL);
    } finally { await unmount(r); }
  });
});

test('detalle: filtros por formato y título, vacío propio y «Limpiar filtros»', async () => {
  await withBackend(() => null, async () => {
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      const select = r.root.findByType('select');
      const input = r.root.findByType('input');
      await act(async () => { select.props.onChange({ target: { value: 'PDF' } }); });
      assert.match(text(r.root), /Guía de fracciones/);
      assert.doesNotMatch(text(r.root), /Presentación de geometría/);
      await act(async () => { input.props.onChange({ target: { value: 'zzz' } }); });
      assert.match(text(r.root), /Sin resultados/);
      await act(async () => { buttons(r, 'Limpiar filtros')[0].props.onClick(); });
      assert.match(text(r.root), /Guía de fracciones/);
      assert.match(text(r.root), /Presentación de geometría/);
      assert.equal(r.root.findByType('select').props.value, 'Todos');
      await act(async () => { r.root.findByType('input').props.onChange({ target: { value: 'GEOMETRIA' } }); });
      assert.doesNotMatch(text(r.root), /Guía de fracciones/);
      assert.match(text(r.root), /Presentación de geometría/);
    } finally { await unmount(r); }
  });
});

test('detalle: error de la lista con Reintentar', async () => {
  let broken = true;
  await withBackend(config => (broken && key(config).endsWith('/301/materials') ? fail(503, 'FILE_STORAGE_UNAVAILABLE')(config) : null), async () => {
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      assert.match(text(r.root), /almacenamiento de archivos no está disponible/);
      assert.ok(!text(r.root).includes(SERVER_TEXT));
      broken = false;
      await act(async () => { buttons(r, 'Reintentar')[0].props.onClick(); });
      await settle();
      assert.match(text(r.root), /Guía de fracciones/);
    } finally { await unmount(r); }
  });
});

interface FakeTab { opener: unknown; closed: number; urls: string[]; location: { replace(url: string): void }; close(): void }
function fakeTab(): FakeTab {
  const tab: FakeTab = { opener: 'window', closed: 0, urls: [], location: { replace: (url: string) => { tab.urls.push(url); } }, close: () => { tab.closed++; } };
  return tab;
}
const downloadButton = (r: ReactTestRenderer, title: string) => buttons(r, `Descargar archivo ${title}`)[0];

test('descarga: cada clic abre una pestaña y pide una URL nueva; la URL solo va a la pestaña', async () => {
  await withBackend(() => null, async ({ requests, window }) => {
    const tabs: FakeTab[] = [];
    window.open = () => { const tab = fakeTab(); tabs.push(tab); return tab; };
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
      await settle();
      await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
      await settle();
      const posts = requests.filter(x => x.startsWith('POST '));
      assert.equal(posts.length, 2);
      assert.match(posts[0], /^POST \/v1\/student\/section-courses\/301\/materials\/\d+\/download-url$/);
      assert.equal(tabs.length, 2);
      for (const tab of tabs) {
        assert.equal(tab.opener, null);
        assert.equal(tab.urls.length, 1);
        assert.match(tab.urls[0], /\/mock\/justificacion-ejemplo\.pdf$/);
        assert.equal(tab.closed, 0);
        assert.ok(!text(r.root).includes(tab.urls[0]));
      }
      assert.doesNotMatch(text(r.root), /Descarga completada|mock\/justificacion/);
      assert.equal(buttons(r, 'Descargar archivo Guía de fracciones')[0].props.disabled, false);
    } finally { await unmount(r); }
  });
});

test('descarga: el botón se bloquea mientras llega la URL y un segundo clic no pide otra', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withBackend(config => (config.method === 'post' ? gate.then(() => null) : null), async ({ requests, window }) => {
    const tab = fakeTab();
    window.open = () => tab;
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
      assert.equal(downloadButton(r, 'Guía de fracciones').props.disabled, true);
      assert.equal(downloadButton(r, 'Presentación de geometría').props.disabled, true);
      await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
      release();
      await settle();
      assert.equal(requests.filter(x => x.startsWith('POST ')).length, 1);
      assert.equal(tab.urls.length, 1);
      assert.equal(downloadButton(r, 'Guía de fracciones').props.disabled, false);
    } finally { release(); await unmount(r); }
  });
});

test('descarga: pestaña bloqueada muestra el aviso y no pide la URL', async () => {
  await withBackend(() => null, async ({ requests, window }) => {
    window.open = () => null;
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
      await settle();
      assert.ok(text(r.root).includes(DOWNLOAD_POPUP_BLOCKED_MESSAGE));
      assert.equal(requests.filter(x => x.startsWith('POST ')).length, 0);
    } finally { await unmount(r); }
  });
});

test('descarga: 404 cierra la pestaña, avisa y recarga la lista; 503 no recarga', async () => {
  for (const [status, code, reloads] of [[404, 'MATERIAL_CONTEXT_UNAVAILABLE', 2], [503, 'FILE_STORAGE_UNAVAILABLE', 1]] as const) {
    await withBackend(config => (config.method === 'post' ? fail(status, code)(config) : null), async ({ requests, window }) => {
      const tab = fakeTab();
      window.open = () => tab;
      const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
      try {
        await act(async () => { downloadButton(r, 'Guía de fracciones').props.onClick(); });
        await settle();
        await settle();
        assert.equal(tab.closed, 1, String(status));
        assert.deepEqual(tab.urls, []);
        assert.equal(count(requests, 'GET /v1/student/section-courses/301/materials'), reloads, String(status));
        const body = text(r.root);
        assert.ok(status === 404 ? body.includes(STUDENT_MATERIAL_UNAVAILABLE_MESSAGE) : /almacenamiento de archivos/.test(body));
        assert.ok(!body.includes(SERVER_TEXT));
      } finally { await unmount(r); }
    });
  }
});

test('cambiar sectionCourseId con la vista montada descarta la lista anterior y no mezcla materiales', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withBackend(config => (key(config).endsWith('/301/materials') ? gate.then(() => null) : null), async () => {
    const wrap = (id: number) => <AppRouterContext.Provider value={router}><StudentProfileProvider><VistaDetalleMateriales sectionCourseId={id} /></StudentProfileProvider></AppRouterContext.Provider>;
    const r = await mount(<VistaDetalleMateriales sectionCourseId={301} />);
    try {
      await act(async () => { r.update(wrap(302)); });
      await settle();
      assert.match(text(r.root), /Lectura del mes/);
      assert.match(text(r.root), /Comunicación/);
      release();
      await settle();
      const body = text(r.root);
      assert.match(body, /Lectura del mes/);
      assert.doesNotMatch(body, /Guía de fracciones|Presentación de geometría/);
    } finally { release(); await unmount(r); }
  });
});

test('reload de los cursos aborta los conteos en vuelo: uno tardío no pisa el reintento', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  const stale = (config: InternalAxiosRequestConfig) => okReply(config, [material({ id: 1 })]);
  await withBackend(config => {
    if (!key(config).endsWith('/301/materials')) return null;
    if (first) { first = false; return gate.then(() => stale(config)); }
    return null;
  }, async ({ requests }) => {
    let probe!: StudentMaterialCourses;
    function Probe() { probe = useStudentMaterialCourses(); return null; }
    const r = await mount(<Probe />);
    try {
      await act(async () => { probe.reload(); });
      await settle();
      assert.equal(probe.counts[301], 2);
      release();
      await settle();
      assert.equal(probe.counts[301], 2);
      assert.equal(count(requests, 'GET /v1/student/section-courses/301/materials'), 2);
    } finally { release(); await unmount(r); }
  });
});
