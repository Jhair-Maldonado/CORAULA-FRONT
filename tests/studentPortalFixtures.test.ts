import test from 'node:test';
import assert from 'node:assert/strict';
import axios, { type AxiosAdapter } from 'axios';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockStore } from '../src/mocks/http/fixtures/shared';

// Fixtures MOCK de /v1/student/* (FRONT #171 y #172): validaciones de rango, roles y estados de libreta. Datos ficticios.
const NOW = new Date('2026-11-23T15:00:00Z');

async function client(email: string) {
  const mock = createMockAdapter({ latencyMs: 0, store: createMockStore(() => NOW), warn: () => {} }) as AxiosAdapter;
  const http = axios.create({ baseURL: 'http://localhost:8080/api', adapter: mock, validateStatus: () => true });
  const login = await http.post('/v1/auth/login', { email, password: 'cualquier-clave' });
  http.defaults.headers.common.Authorization = `Bearer ${(login.data as { token: string }).token}`;
  return http;
}
const code = (data: unknown) => (data as { code?: string }).code;

test('attendance: from/to ausentes o inválidos → 400 VALIDATION_ERROR', async () => {
  const http = await client('alumno@demo.local');
  for (const params of [{}, { from: '2026-11-01' }, { to: '2026-11-23' }, { from: 'ayer', to: '2026-11-23' }, { from: '2026-02-31', to: '2026-03-01' }]) {
    const res = await http.get('/v1/student/attendance', { params });
    assert.equal(res.status, 400);
    assert.equal(code(res.data), 'VALIDATION_ERROR');
  }
});

test('attendance: from > to → DATE_RANGE_INVALID; 93 días → DATE_RANGE_TOO_LONG; 92 días → 200', async () => {
  const http = await client('alumno@demo.local');
  const invalid = await http.get('/v1/student/attendance', { params: { from: '2026-11-23', to: '2026-11-01' } });
  assert.equal(invalid.status, 400);
  assert.equal(code(invalid.data), 'DATE_RANGE_INVALID');
  const tooLong = await http.get('/v1/student/attendance', { params: { from: '2026-08-01', to: '2026-11-01' } });
  assert.equal(tooLong.status, 400);
  assert.equal(code(tooLong.data), 'DATE_RANGE_TOO_LONG');
  const limit = await http.get('/v1/student/attendance', { params: { from: '2026-08-01', to: '2026-10-31' } });
  assert.equal(limit.status, 200);
});

test('attendance: respeta from y to', async () => {
  const http = await client('alumno@demo.local');
  const res = await http.get('/v1/student/attendance', { params: { from: '2026-11-02', to: '2026-11-06' } });
  assert.equal(res.status, 200);
  const data = res.data as { from: string; to: string; records: Array<{ date: string }> };
  assert.equal(data.from, '2026-11-02');
  assert.ok(data.records.length > 0 && data.records.every(r => r.date >= '2026-11-02' && r.date <= '2026-11-06'));
});

test('DOCENTE y APODERADO reciben 403 en todas las rutas del alumno', async () => {
  for (const email of ['docente@demo.local', 'padre@demo.local']) {
    const http = await client(email);
    for (const url of ['/v1/student/me', '/v1/student/schedule', '/v1/student/section-courses', '/v1/student/bimesters/published', '/v1/student/bimesters/13/report', '/v1/student/bimesters/13/report.pdf']) {
      const res = await http.get(url);
      assert.equal(res.status, 403, `${email} ${url}`);
      assert.equal(code(res.data), undefined);
    }
    assert.equal((await http.get('/v1/student/attendance', { params: { from: '2026-11-01', to: '2026-11-23' } })).status, 403);
  }
});

test('report: bimestre no publicado → 409 REPORT_NOT_PUBLISHED; inexistente → 404 REPORT_NOT_FOUND; id inválido → 400', async () => {
  const http = await client('alumno@demo.local');
  const store = createMockStore(() => NOW);
  const unpublished = store.bimesters.find(b => !store.publications.some(p => p.bimesterId === b.id));
  assert.ok(unpublished, 'el store ficticio debe tener un bimestre sin publicar');
  const conflict = await http.get(`/v1/student/bimesters/${unpublished.id}/report`);
  assert.equal(conflict.status, 409);
  assert.equal(code(conflict.data), 'REPORT_NOT_PUBLISHED');
  const missing = await http.get('/v1/student/bimesters/999999/report');
  assert.equal(missing.status, 404);
  assert.equal(code(missing.data), 'REPORT_NOT_FOUND');
  assert.equal((await http.get('/v1/student/bimesters/abc/report')).status, 400);
});

test('report.pdf: 200 con application/pdf, attachment saneado y no-store; el blob empieza con %PDF', async () => {
  const http = await client('alumno@demo.local');
  const res = await http.get('/v1/student/bimesters/13/report.pdf', { responseType: 'blob' });
  assert.equal(res.status, 200);
  assert.match(String(res.headers['content-type']), /^application\/pdf/);
  assert.match(String(res.headers['content-disposition']), /^attachment; filename="libreta-[A-Za-z0-9_-]+-3\.pdf"$/);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.data instanceof Blob && res.data.size > 0);
  assert.equal(await (res.data as Blob).slice(0, 4).text(), '%PDF');
});

test('report.pdf: 409 REPORT_NOT_PUBLISHED, 404 REPORT_NOT_FOUND y 400 con id inválido', async () => {
  const http = await client('alumno@demo.local');
  const store = createMockStore(() => NOW);
  const unpublished = store.bimesters.find(b => !store.publications.some(p => p.bimesterId === b.id));
  assert.ok(unpublished);
  const conflict = await http.get(`/v1/student/bimesters/${unpublished.id}/report.pdf`);
  assert.equal(conflict.status, 409);
  assert.equal(code(conflict.data), 'REPORT_NOT_PUBLISHED');
  const missing = await http.get('/v1/student/bimesters/999999/report.pdf');
  assert.equal(missing.status, 404);
  assert.equal(code(missing.data), 'REPORT_NOT_FOUND');
  assert.equal((await http.get('/v1/student/bimesters/abc/report.pdf')).status, 400);
});

// FRONT #52: materiales del alumno (BACK #183). El alumno 57 está en la sección 10: cursos 301, 302 y 303.
test('materials: solo PUBLICADO del curso propio; 303 vacío; curso ajeno o id inválido → 404 MATERIAL_CONTEXT_UNAVAILABLE', async () => {
  const http = await client('alumno@demo.local');
  const own = await http.get('/v1/student/section-courses/301/materials');
  assert.equal(own.status, 200);
  const list = own.data as Array<{ id: number; title: string; status: string; sectionCourseId: number }>;
  assert.deepEqual(list.map(m => m.title).sort(), ['Guía de fracciones', 'Presentación de geometría']);
  assert.ok(list.every(m => m.status === 'PUBLICADO' && m.sectionCourseId === 301));
  assert.equal(((await http.get('/v1/student/section-courses/302/materials')).data as unknown[]).length, 1);
  assert.deepEqual((await http.get('/v1/student/section-courses/303/materials')).data, []);
  for (const url of ['/v1/student/section-courses/304/materials', '/v1/student/section-courses/999999/materials', '/v1/student/section-courses/abc/materials']) {
    const res = await http.get(url);
    assert.equal(res.status, 404, url);
    assert.equal(code(res.data), 'MATERIAL_CONTEXT_UNAVAILABLE');
  }
});

test('materials download-url: 200 con url y 300 s; retirado, de otro curso o ajeno → 404 MATERIAL_CONTEXT_UNAVAILABLE', async () => {
  const http = await client('alumno@demo.local');
  const [published] = (await http.get('/v1/student/section-courses/301/materials')).data as Array<{ id: number }>;
  const ok = await http.post(`/v1/student/section-courses/301/materials/${published.id}/download-url`);
  assert.equal(ok.status, 200);
  assert.equal((ok.data as { expiresInSeconds: number }).expiresInSeconds, 300);
  assert.match((ok.data as { url: string }).url, /^https?:\/\//);
  // El retirado («Práctica anterior») existe en el store pero el alumno nunca lo ve ni lo descarga.
  const store = createMockStore(() => NOW);
  const withdrawn = store.materials.find(m => m.status === 'RETIRADO');
  assert.ok(withdrawn);
  for (const url of [
    `/v1/student/section-courses/${withdrawn.sectionCourseId}/materials/${withdrawn.id}/download-url`,
    `/v1/student/section-courses/302/materials/${published.id}/download-url`,
    `/v1/student/section-courses/304/materials/${published.id}/download-url`,
    '/v1/student/section-courses/301/materials/999999/download-url',
  ]) {
    const res = await http.post(url);
    assert.equal(res.status, 404, url);
    assert.equal(code(res.data), 'MATERIAL_CONTEXT_UNAVAILABLE');
  }
});

test('materials: DOCENTE y APODERADO reciben 403 sin code', async () => {
  for (const email of ['docente@demo.local', 'padre@demo.local']) {
    const http = await client(email);
    const list = await http.get('/v1/student/section-courses/301/materials');
    assert.equal(list.status, 403, email);
    assert.equal(code(list.data), undefined);
    assert.equal((await http.post('/v1/student/section-courses/301/materials/1/download-url')).status, 403, email);
  }
});
