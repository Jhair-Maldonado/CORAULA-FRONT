import test from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import {
  ATTENDANCE_FILTER_OPTIONS, attendanceRangeOf, buildStudentMonth, clampMonth, filterRecords, monthBounds, monthLabel, monthNavigation,
  presentOfTotalLabel, sessionDetail, sessionsLabel, stepMonth, summarize,
} from '../src/adapters/studentAttendanceAdapter';
import {
  ALL_COURSES, areaRows, bimesterOptions, courseFilterOptions, courseRows, gradeCell, publishedBadge, resolveBimester,
} from '../src/adapters/studentReportAdapter';
import httpClient from '../src/services/httpClient';
import { studentPortalService } from '../src/services/student/studentPortalService';
import { studentPortalErrorCode, studentReadErrorMessage } from '../src/services/student/studentErrors';
import { GuardianContractError } from '../src/lib/guardianContract';
import type { StudentAttendanceRecord, StudentAttendanceResponse, StudentBimesterReport, StudentPublishedBimester } from '../src/types/studentPortalApi';

// FRONT #173 y #174: adaptadores de asistencia y libreta del alumno y descarga del PDF. Datos ficticios; sin red.

// ---- asistencia: límites de mes ----

test('límites de mes: de enero del año actual (Lima) al mes actual', () => {
  assert.deepEqual(monthBounds('2026-11-23'), { first: { year: 2026, month: 1 }, last: { year: 2026, month: 11 } });
  assert.deepEqual(monthBounds('2026-01-01'), { first: { year: 2026, month: 1 }, last: { year: 2026, month: 1 } });
});

test('navegación: «‹» deshabilitado en enero y «›» en el mes actual; nunca futuro', () => {
  const today = '2026-11-23';
  assert.deepEqual(monthNavigation({ year: 2026, month: 11 }, today), { canPrev: true, canNext: false });
  assert.deepEqual(monthNavigation({ year: 2026, month: 1 }, today), { canPrev: false, canNext: true });
  assert.deepEqual(monthNavigation({ year: 2026, month: 6 }, today), { canPrev: true, canNext: true });
  assert.deepEqual(stepMonth({ year: 2026, month: 11 }, 1, today), { year: 2026, month: 11 });
  assert.deepEqual(stepMonth({ year: 2026, month: 1 }, -1, today), { year: 2026, month: 1 });
  assert.deepEqual(stepMonth({ year: 2026, month: 11 }, -1, today), { year: 2026, month: 10 });
  assert.deepEqual(clampMonth({ year: 2027, month: 3 }, today), { year: 2026, month: 11 });
  assert.deepEqual(clampMonth({ year: 2025, month: 12 }, today), { year: 2026, month: 1 });
});

test('día 1 del mes: el mes actual solo tiene ese día y ambos botones quedan deshabilitados en enero', () => {
  assert.deepEqual(attendanceRangeOf({ year: 2026, month: 3 }, '2026-03-01'), { from: '2026-03-01', to: '2026-03-01' });
  assert.deepEqual(monthNavigation({ year: 2026, month: 1 }, '2026-01-01'), { canPrev: false, canNext: false });
});

test('cruce de año: a las 21:00 de Lima del 31 de diciembre ya es 1 de enero en UTC y el mes sigue siendo diciembre', async () => {
  const { limaToday } = await import('../src/lib/limaClock');
  const today = limaToday(new Date('2027-01-01T02:00:00Z'));
  assert.equal(today, '2026-12-31');
  assert.deepEqual(monthBounds(today).last, { year: 2026, month: 12 });
  assert.deepEqual(attendanceRangeOf({ year: 2026, month: 12 }, today), { from: '2026-12-01', to: '2026-12-31' });
  // Al día siguiente (Lima) el rango navegable pasa a enero de 2027.
  const next = limaToday(new Date('2027-01-01T06:00:00Z'));
  assert.deepEqual(monthBounds(next), { first: { year: 2027, month: 1 }, last: { year: 2027, month: 1 } });
  assert.deepEqual(clampMonth({ year: 2026, month: 12 }, next), { year: 2027, month: 1 });
});

test('rango del mes: mes actual recorta a hoy; mes pasado va completo; etiqueta es-PE', () => {
  assert.deepEqual(attendanceRangeOf({ year: 2026, month: 11 }, '2026-11-23'), { from: '2026-11-01', to: '2026-11-23' });
  assert.deepEqual(attendanceRangeOf({ year: 2026, month: 2 }, '2026-11-23'), { from: '2026-02-01', to: '2026-02-28' });
  assert.equal(monthLabel(2026, 11), 'noviembre de 2026');
});

// ---- asistencia: filtros, resumen y calendario ----

let nextId = 1;
const rec = (date: string, status: StudentAttendanceRecord['status'], extra: Partial<StudentAttendanceRecord> = {}): StudentAttendanceRecord => ({
  date, courseName: 'Matemática', startTime: '08:00:00', endTime: '09:30:00', status, attendanceId: nextId++, justified: false, justification: null, ...extra,
});
const response = (records: StudentAttendanceRecord[]): StudentAttendanceResponse => ({
  studentId: 57, from: '2026-11-01', to: '2026-11-23',
  summary: {
    total: records.length, present: records.filter(r => r.status === 'PRESENTE').length,
    late: records.filter(r => r.status === 'TARDANZA').length, absent: records.filter(r => r.status === 'INASISTENCIA').length,
  },
  records,
});
const RECORDS = [
  rec('2026-11-02', 'PRESENTE'),
  rec('2026-11-03', 'TARDANZA'),
  rec('2026-11-04', 'INASISTENCIA'),
  rec('2026-11-05', 'INASISTENCIA', { justified: true, justification: { id: 1, status: 'APROBADA' } }),
  rec('2026-11-06', 'TARDANZA', { justification: { id: 2, status: 'PENDIENTE' } }),
];

test('filtros: Todas, Presentes, Tardanzas, Inasistencias y Justificadas (flag justified, sin sembrar el store)', () => {
  assert.deepEqual(ATTENDANCE_FILTER_OPTIONS.map(o => o.label), ['Todas las marcaciones', 'Presentes', 'Tardanzas', 'Inasistencias', 'Justificadas']);
  assert.equal(filterRecords(RECORDS, 'all').length, 5);
  assert.deepEqual(filterRecords(RECORDS, 'present').map(r => r.date), ['2026-11-02']);
  assert.deepEqual(filterRecords(RECORDS, 'late').map(r => r.date), ['2026-11-03', '2026-11-06']);
  assert.deepEqual(filterRecords(RECORDS, 'absent').map(r => r.date), ['2026-11-04', '2026-11-05']);
  assert.deepEqual(filterRecords(RECORDS, 'justified').map(r => r.date), ['2026-11-05']);
  assert.deepEqual(filterRecords([rec('2026-11-02', 'PRESENTE')], 'justified'), []);
});

test('resumen: presentes, tardanzas, inasistencias y faltas justificadas (INASISTENCIA y justified); sin porcentaje', () => {
  const summary = summarize(response(RECORDS));
  assert.deepEqual(summary, { total: 5, present: 1, late: 2, absent: 2, justifiedAbsences: 1 });
  assert.equal(presentOfTotalLabel(summary), '1 de 5 sesiones');
  assert.doesNotMatch(presentOfTotalLabel(summary), /%/);
  assert.equal(sessionsLabel(1), '1 sesión');
  assert.equal(sessionsLabel(2), '2 sesiones');
});

test('resumen: sin respuesta o sin sesiones todo es cero; una tardanza justificada no cuenta como falta justificada', () => {
  assert.equal(summarize(null), null, 'cargando o con error no hay cifras');
  assert.deepEqual(summarize(response([])), { total: 0, present: 0, late: 0, absent: 0, justifiedAbsences: 0 });
  const late = summarize(response([rec('2026-11-03', 'TARDANZA', { justified: true, justification: { id: 3, status: 'APROBADA' } })]));
  assert.equal(late?.justifiedAbsences, 0);
});

const cellOf = (records: StudentAttendanceRecord[], day: number) =>
  buildStudentMonth(records, 2026, 11, '2026-11-23').flat().find(c => c?.day === day) ?? null;

test('calendario: semanas de lunes a domingo, huecos nulos y días sin sesiones, de fin de semana y futuros', () => {
  const weeks = buildStudentMonth([], 2026, 11, '2026-11-23');
  assert.ok(weeks.every(w => w.length === 7));
  assert.equal(weeks[0].filter(c => c === null).length, 6, '1 de noviembre de 2026 es domingo');
  assert.equal(cellOf([], 1)?.kind, 'fin_semana');
  assert.equal(cellOf([], 2)?.kind, 'sin_registro');
  assert.equal(cellOf([], 24)?.kind, 'futuro');
  assert.equal(cellOf([], 24)?.label, 'martes, 24 de noviembre: aún no ocurre');
});

test('calendario: el día toma el peor estado de sus sesiones (inasistencia, tardanza, justificada, presente)', () => {
  const day = '2026-11-10';
  assert.equal(cellOf([rec(day, 'PRESENTE'), rec(day, 'TARDANZA', { startTime: '10:00:00' }), rec(day, 'INASISTENCIA', { startTime: '11:00:00' })], 10)?.kind, 'inasistencia');
  assert.equal(cellOf([rec(day, 'PRESENTE'), rec(day, 'TARDANZA', { startTime: '10:00:00' })], 10)?.kind, 'tardanza');
  assert.equal(cellOf([rec(day, 'PRESENTE'), rec(day, 'INASISTENCIA', { justified: true, startTime: '10:00:00' })], 10)?.kind, 'justificada');
  assert.equal(cellOf([rec(day, 'PRESENTE')], 10)?.kind, 'presente');
  assert.equal(cellOf([rec(day, 'TARDANZA'), rec(day, 'INASISTENCIA', { justified: true, startTime: '10:00:00' })], 10)?.kind, 'tardanza');
});

test('calendario: sesiones ordenadas por hora con curso, horario, estado y justificación, sin acciones del apoderado', () => {
  const cell = cellOf([
    rec('2026-11-04', 'INASISTENCIA', { courseName: 'Historia', startTime: '10:00:00', endTime: '11:30:00', justification: { id: 9, status: 'OBSERVADA' } }),
    rec('2026-11-04', 'PRESENTE', { courseName: 'Matemática' }),
  ], 4);
  assert.ok(cell);
  assert.deepEqual(cell.sessions.map(s => s.courseName), ['Matemática', 'Historia']);
  assert.equal(sessionDetail(cell.sessions[0]), 'Matemática 08:00–09:30, Presente');
  assert.equal(sessionDetail(cell.sessions[1]), 'Historia 10:00–11:30, Inasistencia, Justificación observada');
  assert.match(cell.label, /^miércoles, 4 de noviembre: Inasistencia, 2 sesiones\./);
  assert.doesNotMatch(cell.label, /[Ss]e puede justificar|plazo|vencido|PRESENTE|INASISTENCIA|\d{4}-\d{2}-\d{2}/);
  const approved = cellOf([rec('2026-11-05', 'INASISTENCIA', { justified: true, justification: { id: 1, status: 'APROBADA' } })], 5);
  assert.equal(approved?.sessions[0].justificacionLabel, 'Justificada');
  assert.equal(cellOf([rec('2026-11-06', 'TARDANZA')], 6)?.sessions[0].justificacionLabel, null);
});

// ---- libreta ----

const published = (id: number, number: number, name: string, period: string, periodId = 1): StudentPublishedBimester => ({
  bimesterId: id, number, name, academicPeriodId: periodId, academicPeriodName: period, publishedAt: '2026-10-09T10:00:00-05:00', revision: 1,
});
const REPORT: StudentBimesterReport = {
  student: { id: 57, code: 'C26000057', fullName: 'Ana Arias Demo' },
  section: { id: 10, name: 'A', grade: 5, level: 'PRIMARY' },
  period: { id: 1, name: 'Año Escolar 2026' },
  bimester: { id: 13, number: 3, name: 'III Bimestre' },
  courses: [
    { name: 'Matemática', areaName: 'Matemática', criteria: [{ name: 'Resuelve problemas', grade: 14 }, { name: 'Argumenta', grade: 10.5 }], grade: 12 },
    { name: 'Inglés', areaName: 'Comunicación', criteria: [{ name: 'Se comunica', grade: null }], grade: null },
    { name: 'Historia', areaName: 'Personal Social', criteria: [], grade: 10.5 },
  ],
  areas: [{ name: 'Matemática', grade: 12 }, { name: 'Comunicación', grade: null }],
  publishedAt: '2026-10-09T10:00:00-05:00',
  revision: 1,
};

test('libreta: opciones «{bimestre} · {periodo}» únicas y por defecto la primera (la más reciente)', () => {
  const list = [published(13, 3, 'III Bimestre', 'Año 2026'), published(12, 2, 'II Bimestre', 'Año 2026'), published(13, 3, 'III Bimestre', 'Año 2026'), published(40, 3, 'III Bimestre', 'Año 2026', 2)];
  const options = bimesterOptions(list);
  assert.deepEqual(options.map(o => o.label), ['III Bimestre · Año 2026', 'II Bimestre · Año 2026', 'III Bimestre · Año 2026 (2)']);
  assert.equal(new Set(options.map(o => o.label)).size, options.length);
  assert.equal(resolveBimester(options, null), 13);
  assert.equal(resolveBimester(options, 12), 12);
  assert.equal(resolveBimester(options, 999), 13, 'una selección que ya no está publicada vuelve a la más reciente');
  assert.equal(resolveBimester([], 12), null);
});

test('libreta: nota null es «—» sin color; 10,5 se resalta y 11 no; enteros sin decimales', () => {
  assert.deepEqual(gradeCell(null), { label: '—', failing: false, hasGrade: false });
  assert.deepEqual(gradeCell(10.5), { label: '10,50', failing: true, hasGrade: true });
  assert.deepEqual(gradeCell(11), { label: '11', failing: false, hasGrade: true });
  assert.deepEqual(gradeCell(10.99), { label: '10,99', failing: true, hasGrade: true });
});

test('libreta: filas por curso con criterios, área y final; el filtro deja un curso; áreas', () => {
  const all = courseRows(REPORT);
  assert.equal(all.length, 3);
  assert.deepEqual(all[0].criteria.map(k => [k.name, k.grade.label]), [['Resuelve problemas', '14'], ['Argumenta', '10,50']]);
  assert.equal(all[0].criteria[1].grade.failing, true);
  assert.equal(all[0].areaName, 'Matemática');
  assert.equal(all[1].final.label, '—');
  assert.equal(all[1].final.hasGrade, false);
  assert.equal(all[2].final.label, '10,50');
  assert.equal(all[2].final.failing, true);
  assert.equal(all[2].criteria.length, 0);
  assert.deepEqual(courseRows(REPORT, 'Inglés').map(r => r.courseName), ['Inglés']);
  assert.deepEqual(courseRows(REPORT, ALL_COURSES).length, 3);
  assert.deepEqual(courseRows(REPORT, 'No existe'), []);
  assert.deepEqual(courseFilterOptions(REPORT), [ALL_COURSES, 'Matemática', 'Inglés', 'Historia']);
  assert.deepEqual(courseFilterOptions(null), [ALL_COURSES]);
  assert.deepEqual(areaRows(REPORT).map(a => [a.name, a.grade.label]), [['Matemática', '12'], ['Comunicación', '—']]);
});

test('libreta: «Publicada el dd/mm/aaaa» con la fecha de Lima', () => {
  assert.equal(publishedBadge(REPORT), 'Publicada el 09/10/2026');
  assert.equal(publishedBadge({ ...REPORT, publishedAt: '2026-10-09T23:30:00-05:00' }), 'Publicada el 09/10/2026');
});

// ---- servicio del PDF ----

type Reply = { status?: number; data: unknown; headers?: Record<string, string> };
async function withAdapter<T>(reply: (config: InternalAxiosRequestConfig) => Reply, run: (seen: InternalAxiosRequestConfig[]) => Promise<T>): Promise<T> {
  const original = httpClient.defaults.adapter;
  const seen: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async config => {
    seen.push(config);
    const r = reply(config);
    const res = { data: r.data, status: r.status ?? 200, statusText: '', headers: r.headers ?? {}, config } as AxiosResponse;
    if (res.status >= 400) throw new AxiosError('Request failed', String(res.status), config, null, res);
    return res;
  };
  httpClient.defaults.adapter = adapter;
  try { return await run(seen); } finally { httpClient.defaults.adapter = original; }
}
const pdfBlob = () => new Blob(['%PDF-1.4 sintético'], { type: 'application/pdf' });

test('reportPdf: pide blob con Accept application/pdf, usa el nombre de Content-Disposition saneado', async () => {
  await withAdapter(() => ({ data: pdfBlob(), headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="libreta-C26000057-3.pdf"' } }), async seen => {
    const pdf = await studentPortalService.reportPdf(13, { fallbackName: 'respaldo.pdf' });
    assert.equal(pdf.fileName, 'libreta-C26000057-3.pdf');
    assert.ok(pdf.blob.size > 0);
    assert.equal(seen[0].url, '/v1/student/bimesters/13/report.pdf');
    assert.equal(seen[0].responseType, 'blob');
    assert.equal(seen[0].headers.get('Accept'), 'application/pdf');
  });
});

test('reportPdf: un nombre con ruta o sin .pdf se sanea o cae al de respaldo', async () => {
  await withAdapter(() => ({ data: pdfBlob(), headers: { 'content-type': 'application/pdf; charset=binary', 'content-disposition': 'attachment; filename="../../etc/pass wd.pdf"' } }), async () => {
    assert.equal((await studentPortalService.reportPdf(13, { fallbackName: 'respaldo.pdf' })).fileName, 'passwd.pdf');
  });
  await withAdapter(() => ({ data: pdfBlob(), headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="malo.exe"' } }), async () => {
    assert.equal((await studentPortalService.reportPdf(13, { fallbackName: 'libreta-C26000057-3.pdf' })).fileName, 'libreta-C26000057-3.pdf');
  });
  await withAdapter(() => ({ data: pdfBlob(), headers: { 'content-type': 'application/pdf' } }), async () => {
    assert.equal((await studentPortalService.reportPdf(13, { fallbackName: 'libreta-alumno-3.pdf' })).fileName, 'libreta-alumno-3.pdf');
    assert.equal((await studentPortalService.reportPdf(13)).fileName, 'libreta-alumno-13.pdf');
  });
});

test('reportPdf: content-type distinto, blob vacío, cuerpo que no es blob o bimestre inválido lanzan error de contrato', async () => {
  const cases: Reply[] = [
    { data: new Blob(['<html>'], { type: 'text/html' }), headers: { 'content-type': 'text/html' } },
    { data: new Blob([], { type: 'application/pdf' }), headers: { 'content-type': 'application/pdf' } },
    { data: 'texto', headers: { 'content-type': 'application/pdf' } },
    { data: pdfBlob(), headers: {} },
    { status: 204, data: pdfBlob(), headers: { 'content-type': 'application/pdf' } },
  ];
  for (const reply of cases) {
    await withAdapter(() => reply, async () => {
      await assert.rejects(studentPortalService.reportPdf(13), GuardianContractError);
    });
  }
  await assert.rejects(studentPortalService.reportPdf(0), GuardianContractError);
  await assert.rejects(studentPortalService.reportPdf(1.5), GuardianContractError);
});

test('reportPdf: el Blob de error con REPORT_NOT_PUBLISHED / REPORT_NOT_FOUND se lee como JSON y da mensaje propio', async () => {
  const body = (code: string) => new Blob([JSON.stringify({ error: 'Conflict', message: 'texto interno del servidor', code })], { type: 'application/json' });
  for (const [status, code, expected] of [
    [409, 'REPORT_NOT_PUBLISHED', 'Tu libreta todavía no está publicada.'],
    [404, 'REPORT_NOT_FOUND', 'Tu libreta no está disponible.'],
  ] as const) {
    await withAdapter(() => ({ status, data: body(code), headers: { 'content-type': 'application/json' } }), async () => {
      const error = await studentPortalService.reportPdf(13).then(() => null, (e: unknown) => e);
      assert.equal(studentPortalErrorCode(error), code);
      const message = studentReadErrorMessage(error, 'reportPdf');
      assert.equal(message, expected);
      assert.doesNotMatch(message, /interno|REPORT_|409|404/);
    });
  }
});

test('reportPdf: un cuerpo de error que no es JSON no rompe; 403, 500 y contrato fallido dan el mensaje genérico propio', async () => {
  await withAdapter(() => ({ status: 500, data: new Blob(['no es json'], { type: 'text/plain' }) }), async () => {
    const error = await studentPortalService.reportPdf(13).then(() => null, (e: unknown) => e);
    assert.equal(studentPortalErrorCode(error), null);
    assert.equal(studentReadErrorMessage(error, 'reportPdf'), 'No se pudo descargar tu libreta. Intenta nuevamente.');
  });
  await withAdapter(() => ({ status: 403, data: new Blob(['{}'], { type: 'application/json' }) }), async () => {
    const error = await studentPortalService.reportPdf(13).then(() => null, (e: unknown) => e);
    assert.equal(studentReadErrorMessage(error, 'reportPdf'), 'Tu cuenta no tiene acceso al portal del estudiante.');
  });
  assert.equal(studentReadErrorMessage(new GuardianContractError('libreta en PDF'), 'reportPdf'), 'No se pudo descargar tu libreta. Intenta nuevamente.');
});
