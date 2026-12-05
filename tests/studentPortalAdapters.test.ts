import test from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, type AxiosResponse } from 'axios';
import {
  NO_TEACHER, buildScheduleOutlook, buildScheduleRows, scheduleShiftLabel, schoolDayOf,
} from '../src/adapters/studentScheduleAdapter';
import {
  NO_PUBLISHED_REPORTS, attendanceKpi, classKpi, courseGradePoints, coursesKpi, currentMonthRange, reportKpi,
} from '../src/adapters/studentHomeAdapter';
import { GuardianContractError } from '../src/lib/guardianContract';
import { limaMinutes, limaToday } from '../src/lib/limaClock';
import {
  STUDENT_NOT_ENROLLED_MESSAGE, STUDENT_NOT_FOUND_MESSAGE, STUDENT_NO_ACCESS, STUDENT_NO_CONNECTION, STUDENT_SESSION_EXPIRED,
  studentPortalErrorCode, studentReadErrorMessage,
} from '../src/services/student/studentErrors';
import type { SchoolDay, StudentAttendanceResponse, StudentBimesterReport, StudentPublishedBimester, StudentScheduleBlock } from '../src/types/studentPortalApi';

// FRONT #171 y #172: adaptadores del inicio y del horario del alumno. Datos ficticios.
// Calendario de referencia: lunes 23, martes 24, viernes 27, sábado 28 y domingo 29 de noviembre de 2026.

let nextId = 1;
const block = (day: SchoolDay, startTime: string, endTime: string, courseName: string, extra: Partial<StudentScheduleBlock> = {}): StudentScheduleBlock => ({
  id: nextId++, sectionCourseId: 5, sectionId: 10, courseId: 3, courseName, teacherId: 7, teacherName: `Prof. ${courseName}`, day, startTime, endTime, classroom: 'Aula 2', ...extra,
});
const WEEK: StudentScheduleBlock[] = [
  block('LUNES', '08:00', '09:30', 'Matemática'),
  block('LUNES', '09:45', '11:15', 'Comunicación'),
  block('LUNES', '11:30', '13:00', 'Ciencia'),
  block('MARTES', '08:00', '09:30', 'Historia'),
  block('VIERNES', '09:45', '11:15', 'Inglés'),
];
const at = (day: string, hhmm: string) => ({ day, minutes: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) });

// ---- horario ----

test('schoolDayOf: lunes a viernes; sábado, domingo y fechas inválidas son null', () => {
  assert.equal(schoolDayOf('2026-11-23'), 'LUNES');
  assert.equal(schoolDayOf('2026-11-25'), 'MIERCOLES');
  assert.equal(schoolDayOf('2026-11-27'), 'VIERNES');
  assert.equal(schoolDayOf('2026-11-28'), null);
  assert.equal(schoolDayOf('2026-11-29'), null);
  assert.equal(schoolDayOf('no-es-fecha'), null);
});

test('grilla: agrupa por hora de inicio, ordena y deja celdas vacías', () => {
  const rows = buildScheduleRows(WEEK);
  assert.deepEqual(rows.map(r => r.startTime), ['08:00', '09:45', '11:30']);
  assert.deepEqual(rows[0].cells, [['Matemática'], ['Historia'], [], [], []]);
  assert.deepEqual(rows[1].cells, [['Comunicación'], [], [], [], ['Inglés']]);
  assert.deepEqual(buildScheduleRows([]), []);
});

test('grilla: dos cursos a la misma hora y día quedan en la misma celda', () => {
  const rows = buildScheduleRows([block('LUNES', '08:00', '09:00', 'Arte'), block('LUNES', '08:00', '09:30', 'Música')]);
  assert.deepEqual(rows[0].cells[0], ['Arte', 'Música']);
});

test('turno: «Horario» con el inicio más temprano y el fin más tardío; null sin bloques', () => {
  assert.equal(scheduleShiftLabel(WEEK), 'Horario 08:00 – 13:00');
  assert.equal(scheduleShiftLabel([block('LUNES', '07:30', '08:00', 'A'), block('MARTES', '14:00', '15:30', 'B')]), 'Horario 07:30 – 15:30');
  assert.equal(scheduleShiftLabel([]), null);
});

test('clase actual: dentro del bloque de hoy; el siguiente y los posteriores salen del mismo día', () => {
  const { day, minutes } = at('2026-11-23', '08:30');
  const outlook = buildScheduleOutlook(WEEK, day, minutes);
  assert.equal(outlook.featured?.kind, 'current');
  assert.equal(outlook.featured?.badge, 'En curso');
  assert.equal(outlook.featured?.item.courseName, 'Matemática');
  assert.equal(outlook.featured?.item.timeLabel, '08:00 – 09:30');
  assert.deepEqual(outlook.laterToday.map(c => c.courseName), ['Comunicación', 'Ciencia']);
  assert.deepEqual(outlook.remainingToday.map(c => [c.courseName, c.current]), [['Matemática', true], ['Comunicación', false], ['Ciencia', false]]);
});

test('el inicio del bloque cuenta como en curso y la hora de fin ya no', () => {
  assert.equal(buildScheduleOutlook(WEEK, '2026-11-23', 8 * 60).featured?.kind, 'current');
  const atEnd = buildScheduleOutlook(WEEK, '2026-11-23', 9 * 60 + 30);
  assert.equal(atEnd.featured?.kind, 'next');
  assert.equal(atEnd.featured?.item.courseName, 'Comunicación');
});

test('siguiente clase del mismo día: entre dos bloques', () => {
  const { day, minutes } = at('2026-11-23', '09:35');
  const outlook = buildScheduleOutlook(WEEK, day, minutes);
  assert.equal(outlook.featured?.kind, 'next');
  assert.equal(outlook.featured?.badge, 'Siguiente');
  assert.equal(outlook.featured?.item.courseName, 'Comunicación');
  assert.deepEqual(outlook.laterToday.map(c => c.courseName), ['Ciencia']);
});

test('siguiente día hábil: terminadas las clases de hoy, el primer bloque del día siguiente con clases', () => {
  const tuesday = buildScheduleOutlook(WEEK, '2026-11-23', 14 * 60);
  assert.equal(tuesday.featured?.kind, 'later');
  assert.equal(tuesday.featured?.badge, 'Martes 08:00');
  assert.equal(tuesday.featured?.item.courseName, 'Historia');
  assert.deepEqual(tuesday.laterToday, []);
  assert.deepEqual(tuesday.remainingToday, []);
  // Martes sin clases por la tarde: el miércoles no tiene bloques y se salta hasta el viernes.
  const friday = buildScheduleOutlook(WEEK, '2026-11-24', 14 * 60);
  assert.equal(friday.featured?.badge, 'Viernes 09:45');
});

test('fin de semana: sin bloques hoy; la siguiente clase es la del lunes', () => {
  for (const day of ['2026-11-28', '2026-11-29']) {
    const outlook = buildScheduleOutlook(WEEK, day, 10 * 60);
    assert.deepEqual(outlook.remainingToday, []);
    assert.deepEqual(outlook.laterToday, []);
    assert.equal(outlook.featured?.badge, 'Lunes 08:00');
  }
  // Viernes tarde: lunes está a 3 días.
  assert.equal(buildScheduleOutlook(WEEK, '2026-11-27', 12 * 60).featured?.badge, 'Lunes 08:00');
});

test('sin bloques no hay clase destacada ni restantes', () => {
  const outlook = buildScheduleOutlook([], '2026-11-23', 9 * 60);
  assert.equal(outlook.featured, null);
  assert.deepEqual(outlook.laterToday, []);
  assert.deepEqual(outlook.remainingToday, []);
  assert.deepEqual(classKpi(outlook), { value: 'Sin clases', subtitle: 'Tu sección aún no tiene horario publicado' });
  assert.deepEqual(classKpi(null), { value: 'Sin clases', subtitle: 'Tu sección aún no tiene horario publicado' });
});

test('la búsqueda de la siguiente clase llega hasta 7 días adelante', () => {
  const onlyMonday = [block('LUNES', '08:00', '09:00', 'Arte')];
  // Lunes 23 a las 10:00: el siguiente lunes es el día 30 (7 días): entra en el límite.
  assert.equal(buildScheduleOutlook(onlyMonday, '2026-11-23', 10 * 60).featured?.badge, 'Lunes 08:00');
});

test('docente nulo → «Sin docente asignado»; aula nula → null (la fila se omite)', () => {
  const outlook = buildScheduleOutlook([block('LUNES', '08:00', '09:00', 'Arte', { teacherName: null, teacherId: null, classroom: null })], '2026-11-23', 8 * 60 + 5);
  assert.equal(outlook.featured?.item.teacherLabel, NO_TEACHER);
  assert.equal(outlook.featured?.item.classroom, null);
  const blank = buildScheduleOutlook([block('LUNES', '08:00', '09:00', 'Arte', { teacherName: '  ', classroom: ' ' })], '2026-11-23', 8 * 60 + 5);
  assert.equal(blank.featured?.item.teacherLabel, NO_TEACHER);
  assert.equal(blank.featured?.item.classroom, null);
});

test('día de Lima frente a UTC: a las 21:00 de Lima del martes, UTC ya es miércoles y la clase sigue siendo del martes', () => {
  const instant = new Date('2026-11-25T02:00:00Z');
  assert.equal(limaToday(instant), '2026-11-24');
  assert.equal(limaMinutes(instant), 21 * 60);
  const outlook = buildScheduleOutlook(WEEK, limaToday(instant), limaMinutes(instant));
  assert.equal(outlook.remainingToday.length, 0);
  assert.equal(outlook.featured?.badge, 'Viernes 09:45');
  // A las 09:00 de Lima del martes (14:00Z) la clase de Historia está en curso.
  const morning = new Date('2026-11-24T14:00:00Z');
  assert.equal(buildScheduleOutlook(WEEK, limaToday(morning), limaMinutes(morning)).featured?.item.courseName, 'Historia');
});

// ---- inicio ----

test('rango del mes: día 1 a hoy; el día 1 es un solo día y el último día cubre el mes', () => {
  assert.deepEqual(currentMonthRange('2026-11-01'), { from: '2026-11-01', to: '2026-11-01' });
  assert.deepEqual(currentMonthRange('2026-11-17'), { from: '2026-11-01', to: '2026-11-17' });
  assert.deepEqual(currentMonthRange('2026-11-30'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(currentMonthRange('2028-02-29'), { from: '2028-02-01', to: '2028-02-29' });
});

const attendance = (records: Array<[string, boolean]>, late = 0, present = 0): StudentAttendanceResponse => ({
  studentId: 57, from: '2026-11-01', to: '2026-11-23',
  summary: { total: present + late + records.length, present, late, absent: records.length },
  records: records.map(([status, justified], i) => ({
    date: '2026-11-02', courseName: 'Arte', startTime: '08:00', endTime: '09:00', status: status as 'INASISTENCIA', attendanceId: i + 1, justified, justification: null,
  })),
});

test('asistencia del mes: conteos, inasistencias sin justificar y tardanzas; sin porcentaje', () => {
  const kpi = attendanceKpi(attendance([['INASISTENCIA', false], ['INASISTENCIA', true], ['INASISTENCIA', false]], 2, 10));
  assert.equal(kpi.value, '10 de 15 sesiones');
  assert.equal(kpi.subtitle, '2 inasistencias sin justificar · 2 tardanzas');
  assert.doesNotMatch(`${kpi.value} ${kpi.subtitle}`, /%/);
  assert.equal(attendanceKpi(attendance([['INASISTENCIA', false]], 1, 4)).subtitle, '1 inasistencia sin justificar · 1 tardanza');
  assert.equal(attendanceKpi(attendance([['INASISTENCIA', true]], 0, 4)).subtitle, '0 inasistencias sin justificar · 0 tardanzas');
});

test('asistencia del mes sin sesiones: «Sin sesiones»', () => {
  assert.equal(attendanceKpi(attendance([], 0, 0)).value, 'Sin sesiones');
});

const published = (extra: Partial<StudentPublishedBimester> = {}): StudentPublishedBimester => ({
  bimesterId: 13, number: 3, name: 'Bimestre 3', academicPeriodId: 1, academicPeriodName: 'Año escolar 2026', publishedAt: '2026-10-09T10:00:00-05:00', revision: 1, ...extra,
});

test('libreta: nombre, periodo y fecha es-PE; sin libretas, «Sin libretas publicadas»', () => {
  assert.deepEqual(reportKpi(published()), { value: 'Bimestre 3', subtitle: 'Año escolar 2026 · 9 de octubre de 2026' });
  // Cerca de medianoche de Lima el día es el de Lima, no el de UTC.
  assert.equal(reportKpi(published({ publishedAt: '2026-10-09T23:30:00-05:00' })).subtitle, 'Año escolar 2026 · 9 de octubre de 2026');
  assert.deepEqual(reportKpi(null), { value: NO_PUBLISHED_REPORTS, subtitle: null });
  assert.equal(NO_PUBLISHED_REPORTS, 'Sin libretas publicadas');
});

const reportOf = (grades: Array<number | null>): StudentBimesterReport => ({
  student: { id: 57, code: 'C26000057', fullName: 'Ana Arias Demo' }, section: { id: 10, name: 'A', grade: 5, level: 'SECONDARY' },
  period: { id: 1, name: '2026' }, bimester: { id: 13, number: 3, name: 'Bimestre 3' },
  courses: grades.map((grade, i) => ({ name: `Curso ${i}`, areaName: 'Área', criteria: [], grade })), areas: [], publishedAt: '2026-10-09T10:00:00-05:00', revision: 1,
});

test('gráfico: solo cursos con nota; 10,9 desaprueba y 11 aprueba; report sin cursos da lista vacía', () => {
  assert.deepEqual(courseGradePoints(reportOf([14, null, 10.9, 11])).map(p => [p.curso, p.nota, p.aprobado]), [['Curso 0', 14, true], ['Curso 2', 10.9, false], ['Curso 3', 11, true]]);
  assert.deepEqual(courseGradePoints(reportOf([])), []);
  assert.deepEqual(courseGradePoints(reportOf([null, null])), []);
});

test('cursos inscritos: singular y plural; sin subtítulo fijo', () => {
  assert.deepEqual(coursesKpi(5), { value: '5 Cursos', subtitle: null });
  assert.deepEqual(coursesKpi(1), { value: '1 Curso', subtitle: null });
});

test('clase actual o siguiente en el indicador', () => {
  assert.deepEqual(classKpi(buildScheduleOutlook(WEEK, '2026-11-23', 8 * 60 + 10)), { value: 'Matemática', subtitle: 'En curso · 08:00 – 09:30' });
  assert.deepEqual(classKpi(buildScheduleOutlook(WEEK, '2026-11-23', 9 * 60 + 35)), { value: 'Comunicación', subtitle: 'Siguiente · 09:45 – 11:15' });
  assert.deepEqual(classKpi(buildScheduleOutlook(WEEK, '2026-11-23', 14 * 60)), { value: 'Historia', subtitle: 'Martes 08:00 – 09:30' });
});

// ---- errores ----

const httpError = (status: number, data?: unknown) =>
  new AxiosError('PRIVATE', 'ERR_TEST', undefined, undefined, { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse);

test('errores: cada código del contrato con su estado da su mensaje propio', () => {
  const cases: Array<[number, string, string]> = [
    [404, 'STUDENT_NOT_ENROLLED', STUDENT_NOT_ENROLLED_MESSAGE],
    [404, 'STUDENT_NOT_FOUND', STUDENT_NOT_FOUND_MESSAGE],
    [404, 'REPORT_NOT_FOUND', 'Tu libreta no está disponible.'],
    [409, 'REPORT_NOT_PUBLISHED', 'Tu libreta todavía no está publicada.'],
    [400, 'DATE_RANGE_INVALID', 'El rango de fechas no es válido.'],
    [400, 'DATE_RANGE_TOO_LONG', 'El rango no puede superar 92 días.'],
    [400, 'VALIDATION_ERROR', 'La consulta no es válida.'],
  ];
  for (const [status, code, message] of cases) {
    const error = httpError(status, { error: 'X', message: 'detalle interno del servidor', code });
    assert.equal(studentPortalErrorCode(error), code);
    assert.equal(studentReadErrorMessage(error, 'schedule'), message);
  }
});

test('errores: un código con un estado ajeno al contrato se ignora y se decide por el estado HTTP', () => {
  const error = httpError(500, { error: 'X', message: 'detalle interno', code: 'STUDENT_NOT_ENROLLED' });
  assert.equal(studentPortalErrorCode(error), null);
  assert.equal(studentReadErrorMessage(error, 'schedule'), 'No se pudo cargar tu horario. Intenta nuevamente.');
});

test('errores: 401, 403, sin respuesta, 404 sin código, 400 sin código y fallos de contrato', () => {
  assert.equal(studentReadErrorMessage(httpError(401, { error: 'x', message: 'token secreto' }), 'attendance'), STUDENT_SESSION_EXPIRED);
  assert.equal(studentReadErrorMessage(httpError(403, { error: 'x', message: 'prohibido' }), 'attendance'), STUDENT_NO_ACCESS);
  assert.equal(STUDENT_NO_ACCESS, 'Tu cuenta no tiene acceso al portal del estudiante.');
  assert.equal(studentReadErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK'), 'attendance'), STUDENT_NO_CONNECTION);
  assert.equal(studentReadErrorMessage(httpError(404, { message: 'x' }), 'schedule'), STUDENT_NOT_FOUND_MESSAGE);
  assert.equal(studentReadErrorMessage(httpError(404, { message: 'x' }), 'report'), 'Tu libreta no está disponible.');
  assert.equal(studentReadErrorMessage(httpError(400, {}), 'attendance'), 'El rango de fechas no es válido.');
  assert.equal(studentReadErrorMessage(httpError(400, {}), 'published'), 'La consulta no es válida.');
  assert.equal(studentReadErrorMessage(new GuardianContractError('horario'), 'schedule'), 'No se pudo cargar tu horario. Intenta nuevamente.');
  assert.equal(studentReadErrorMessage(new Error('boom'), 'sectionCourses'), 'No se pudieron cargar tus cursos. Intenta nuevamente.');
  for (const message of [studentReadErrorMessage(httpError(500, { message: 'stack trace' }), 'report')]) assert.doesNotMatch(message, /stack|trace/);
});
