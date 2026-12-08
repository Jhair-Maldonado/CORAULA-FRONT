import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVERAGE_CAPTION, attendancePercentOrNull, buildChartPoints, buildGradeTable, canRetryMessage, failedEntries, formatAverage, hasTrendLine,
  latestGradeKpis, latestReportCard, okEntries, reportFailureMessage, simpleAverage, type ReportEntry,
} from '../src/adapters/guardianHomeAdapter';
import { GUARDIAN_NOT_GUARDIAN } from '../src/services/padres/guardianErrors';
import type { GuardianBimesterReport, GuardianPublishedBimester } from '../src/types/guardianReportApi';

// Inicio del apoderado (FRONT #214): funciones puras con datos sintéticos.

type CourseSpec = { area: string; name: string; grade: number | null };

const bimester = (id: number, number: number, over: Partial<GuardianPublishedBimester> = {}): GuardianPublishedBimester => ({
  bimesterId: id, number, name: `Bimestre ${number}`, academicPeriodId: 1, academicPeriodName: 'Año escolar 2026',
  publishedAt: '2026-10-09T23:30:00-05:00', revision: 1, ...over,
});
const report = (number: number, courses: CourseSpec[]): GuardianBimesterReport => ({
  student: { id: 57, code: 'C26000057', fullName: 'Ana Arias Prueba' },
  section: { id: 10, name: 'A', grade: 5, level: 'PRIMARY' },
  period: { id: 1, name: 'Año escolar 2026' },
  bimester: { id: 10 + number, number, name: `Bimestre ${number}` },
  courses: courses.map(c => ({ name: c.name, areaName: c.area, criteria: [], grade: c.grade })),
  areas: [], publishedAt: '2026-10-09T23:30:00-05:00', revision: 1,
});
const ok = (b: GuardianPublishedBimester, courses: CourseSpec[]): ReportEntry => ({ bimester: b, status: 'ok', report: report(b.number, courses) });
const failed = (b: GuardianPublishedBimester): ReportEntry => ({ bimester: b, status: 'error', message: reportFailureMessage(b), retryable: true });

const B3 = bimester(13, 3);
const B2 = bimester(12, 2);
const B1 = bimester(11, 1);

test('promedio simple: ignora cursos sin nota y redondea a 1 decimal', () => {
  assert.equal(simpleAverage(report(1, [{ area: 'A', name: 'x', grade: 10 }, { area: 'A', name: 'y', grade: 11 }, { area: 'A', name: 'z', grade: 11 }])), 10.7);
  assert.equal(simpleAverage(report(1, [{ area: 'A', name: 'x', grade: 14 }, { area: 'A', name: 'y', grade: null }, { area: 'A', name: 'z', grade: 15 }])), 14.5);
  assert.equal(simpleAverage(report(1, [{ area: 'A', name: 'x', grade: 10.25 }, { area: 'A', name: 'y', grade: 10.25 }])), 10.3, 'mitad hacia arriba');
  assert.equal(simpleAverage(report(1, [{ area: 'A', name: 'x', grade: 0 }, { area: 'A', name: 'y', grade: 20 }])), 10, '0 es una nota válida');
  assert.equal(simpleAverage(report(1, [{ area: 'A', name: 'x', grade: null }])), null);
  assert.equal(simpleAverage(report(1, [])), null);
});

test('formato del promedio: coma decimal y «—» sin dato', () => {
  assert.equal(formatAverage(14.5), '14,5');
  assert.equal(formatAverage(15), '15,0');
  assert.equal(formatAverage(null), '—');
  assert.equal(formatAverage(undefined), '—');
  assert.equal(AVERAGE_CAPTION, 'Promedio simple de los cursos (referencial)');
});

test('puntos del gráfico: cronológicos, sin bimestres sin notas ni libretas fallidas', () => {
  // La lista llega del más reciente al más antiguo.
  const entries = [
    ok(B3, [{ area: 'A', name: 'x', grade: 12 }, { area: 'A', name: 'y', grade: 13 }]),
    failed(B2),
    ok(B1, [{ area: 'A', name: 'x', grade: null }]),
  ];
  const points = buildChartPoints(entries);
  assert.deepEqual(points.map(p => [p.shortLabel, p.label, p.average]), [['Bim. 3', 'Bimestre 3', 12.5]]);
  assert.equal(hasTrendLine(points), false, 'un solo punto: sin línea');

  const many = buildChartPoints([
    ok(B3, [{ area: 'A', name: 'x', grade: 16 }]), ok(B2, [{ area: 'A', name: 'x', grade: 14 }]), ok(B1, [{ area: 'A', name: 'x', grade: 15 }]),
  ]);
  assert.deepEqual(many.map(p => p.average), [15, 14, 16], 'del Bimestre 1 al 3');
  assert.equal(hasTrendLine(many), true);
  assert.deepEqual(buildChartPoints([]), []);
});

test('varios periodos: la etiqueta incluye el periodo para distinguir bimestres con el mismo número', () => {
  const p2 = bimester(21, 1, { academicPeriodId: 2, academicPeriodName: 'Año escolar 2027' });
  const points = buildChartPoints([ok(p2, [{ area: 'A', name: 'x', grade: 14 }]), ok(B1, [{ area: 'A', name: 'x', grade: 15 }])]);
  assert.deepEqual(points.map(p => p.label), ['Bimestre 1 (Año escolar 2026)', 'Bimestre 1 (Año escolar 2027)']);
});

test('tabla de cursos: una columna por libreta cargada, «—» (null) donde no hay nota, orden área y curso en español', () => {
  const entries = [
    ok(B2, [
      { area: 'Matemática', name: 'Matemática', grade: 12 },
      { area: 'Arte', name: 'Dibujo', grade: 15 },
      { area: 'Álgebra', name: 'Álgebra', grade: null },
    ]),
    failed(B3),
    ok(B1, [
      { area: 'Matemática', name: 'Matemática', grade: 10 },
      { area: 'Comunicación', name: 'Lectura', grade: 18 },
      { area: 'Arte', name: 'Canto', grade: 16 },
    ]),
  ];
  const table = buildGradeTable(entries);
  assert.deepEqual(table.columns.map(c => c.label), ['Bimestre 1', 'Bimestre 2'], 'la libreta fallida no tiene columna');
  assert.deepEqual(table.rows.map(r => [r.areaName, r.courseName, r.cells]), [
    ['Álgebra', 'Álgebra', [null, null]],
    ['Arte', 'Canto', [16, null]],
    ['Arte', 'Dibujo', [null, 15]],
    ['Comunicación', 'Lectura', [18, null]],
    ['Matemática', 'Matemática', [10, 12]],
  ]);
});

test('tabla de cursos: el mismo nombre en áreas distintas son cursos distintos', () => {
  const table = buildGradeTable([ok(B1, [{ area: 'Ciencias', name: 'Laboratorio', grade: 13 }, { area: 'Arte', name: 'Laboratorio', grade: 17 }])]);
  assert.deepEqual(table.rows.map(r => [r.areaName, r.cells[0]]), [['Arte', 17], ['Ciencias', 13]]);
});

test('KPI del último bimestre publicado: promedio simple y cursos en riesgo (< 11)', () => {
  const kpis = latestGradeKpis([
    ok(B3, [{ area: 'A', name: 'x', grade: 10.5 }, { area: 'A', name: 'y', grade: 11 }, { area: 'A', name: 'z', grade: null }, { area: 'A', name: 'w', grade: 9 }]),
    ok(B2, [{ area: 'A', name: 'x', grade: 20 }]),
  ]);
  assert.deepEqual(kpis, { status: 'ok', bimestreLabel: 'Bimestre 3', average: 10.2, atRisk: 2 });
  assert.deepEqual(latestGradeKpis([]), { status: 'none' });
  assert.deepEqual(latestGradeKpis(null), { status: 'none' });
  // Si la libreta más reciente no cargó, no se sustituye por una anterior.
  assert.deepEqual(latestGradeKpis([failed(B3), ok(B2, [{ area: 'A', name: 'x', grade: 20 }])]), { status: 'unavailable', bimestreLabel: 'Bimestre 3' });
  assert.deepEqual(latestGradeKpis([ok(B3, [{ area: 'A', name: 'x', grade: null }])]), { status: 'ok', bimestreLabel: 'Bimestre 3', average: null, atRisk: 0 });
});

test('tarjeta de libreta: «Bimestre N» y fecha de publicación en Lima (dd/mm/aaaa)', () => {
  assert.deepEqual(latestReportCard([B3, B2]), { label: 'Bimestre 3', publishedOn: '09/10/2026' });
  assert.deepEqual(latestReportCard([bimester(1, 1, { publishedAt: '2026-10-10T03:30:00Z' })]), { label: 'Bimestre 1', publishedOn: '09/10/2026' });
  assert.equal(latestReportCard([]), null);
  assert.equal(latestReportCard(null), null);
});

test('asistencia de 30 días en %: solo PRESENTE sobre el total; sin sesiones, null', () => {
  assert.equal(attendancePercentOrNull({ total: 20, present: 18, late: 1, absent: 1 }), 90);
  assert.equal(attendancePercentOrNull({ total: 3, present: 2, late: 0, absent: 1 }), 67);
  assert.equal(attendancePercentOrNull({ total: 0, present: 0, late: 0, absent: 0 }), null);
  assert.equal(attendancePercentOrNull(null), null);
});

test('mensajes y reintento: «No se pudo cargar la libreta del Bimestre N.»; con 403 no se reintenta', () => {
  assert.equal(reportFailureMessage(B2), 'No se pudo cargar la libreta del Bimestre 2.');
  assert.equal(reportFailureMessage(bimester(22, 2, { academicPeriodId: 2, academicPeriodName: 'Año 2025' }), true), 'No se pudo cargar la libreta del Bimestre 2 (Año 2025).');
  assert.equal(canRetryMessage(GUARDIAN_NOT_GUARDIAN), false);
  assert.equal(canRetryMessage('No se pudo cargar la asistencia. Intenta nuevamente.'), true);
  assert.equal(canRetryMessage(null), true);
  const entries = [failed(B3), ok(B2, []), { bimester: B1, status: 'loading' } as ReportEntry];
  assert.deepEqual(failedEntries(entries).map(e => e.bimester.number), [3, 1]);
  assert.deepEqual(okEntries(entries).map(e => e.bimester.number), [2]);
});

test('tolerancia a nulos (R11): sin libretas, sin cursos, notas o nombres nulos', () => {
  assert.deepEqual(buildChartPoints(null), []);
  assert.deepEqual(buildChartPoints(undefined), []);
  assert.deepEqual(buildGradeTable(null), { columns: [], rows: [] });
  assert.equal(simpleAverage(null), null);
  assert.equal(simpleAverage({ courses: undefined } as unknown as GuardianBimesterReport), null);
  const sparse = { ...report(1, []), courses: [{ name: null, areaName: null, criteria: null, grade: undefined }, null] } as unknown as GuardianBimesterReport;
  const table = buildGradeTable([{ bimester: B1, status: 'ok', report: sparse }]);
  assert.equal(table.columns.length, 1);
  assert.deepEqual(table.rows.map(r => [r.areaName, r.courseName, r.cells]), [['', '', [null]]]);
  assert.equal(latestGradeKpis([{ bimester: B1, status: 'ok', report: { ...sparse, courses: undefined } as unknown as GuardianBimesterReport }]).status, 'ok');
  assert.equal(latestReportCard([{ ...B1, publishedAt: undefined } as unknown as GuardianPublishedBimester])?.publishedOn, '—');
});
