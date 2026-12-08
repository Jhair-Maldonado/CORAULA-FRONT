// Rutas simuladas del estudiante (/v1/student). El estudiante de la sesión es Ana (57), la de alumno@demo.local.
// Lee del store compartido (horario, asistencia, publicaciones), así que coincide con lo que ven Secretaría y el apoderado.
import type { StudentAttendanceRecord, StudentSectionCourse } from '@/types/studentPortalApi';
import { isRealDay } from '@/lib/limaClock';
import { fail, ok, positiveInt, type MockReply, type MockRequest, type MockRoute } from '../mockHttp';
import { scheduleBlocks } from './academico';
import { buildMiniPdf, report } from './apoderado';
import { attendanceSessions, latestJustification, mockJustificationAttachmentUrl, studentFullName, type MockStore } from './shared';

const ESTUDIANTE = ['ESTUDIANTE'] as const;
/** Estudiante del store asociado a alumno@demo.local. */
const DEMO_STUDENT_ID = 57;
const MAX_RANGE_DAYS = 92;
const isDay = (v: unknown): v is string => typeof v === 'string' && isRealDay(v);

type StudentRow = MockStore['students'][number];

/**
 * Matrícula activa del estudiante de la sesión, o la respuesta 404 que da el backend.
 * SIMPLIFICACIÓN: sin matrícula activa todas las rutas responden 404 `STUDENT_NOT_ENROLLED`; el backend sí permite historial
 * de `attendance` y `bimesters` para quien tuvo matrícula (docs/student-portal.md).
 */
function enrolled(store: MockStore): { reply: MockReply } | { reply?: undefined; student: StudentRow; sectionId: number; enrollmentId: number } {
  const s = store.students.find(x => x.studentId === DEMO_STUDENT_ID);
  if (!s || s.sectionId === null || s.level === null || s.grade === null || s.enrollmentId === null) {
    return { reply: fail(404, 'La cuenta no tiene matrícula vigente.', 'STUDENT_NOT_ENROLLED') };
  }
  return { student: s, sectionId: s.sectionId, enrollmentId: s.enrollmentId };
}

function validRange(from: unknown, to: unknown): from is string {
  if (!isDay(from) || !isDay(to)) return false;
  return from <= to && (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 <= MAX_RANGE_DAYS;
}

/** Libretas publicadas a las que pertenece la matrícula, la más reciente primero (como el selector del backend). */
function publishedFor(store: MockStore, enrollmentId: number) {
  return store.publications
    .filter(p => p.enrollmentIds.includes(enrollmentId))
    .map(p => ({ p, b: store.bimesters.find(b => b.id === p.bimesterId)! }))
    .sort((x, y) => y.b.number - x.b.number);
}

/** Validación común de `report` y `report.pdf`: matrícula, bimestre, publicación y pertenencia; si todo cuadra, la libreta. */
function publishedReportFor({ store, params }: MockRequest): MockReply | ReturnType<typeof report> {
  const current = enrolled(store);
  if (current.reply) return current.reply;
  const bimesterId = positiveInt(params.bimesterId);
  if (bimesterId === null) return fail(400, 'El bimestre no es válido.', 'VALIDATION_ERROR');
  if (!store.bimesters.some(b => b.id === bimesterId)) return fail(404, 'La libreta no existe.', 'REPORT_NOT_FOUND');
  const publication = store.publications.find(p => p.bimesterId === bimesterId);
  if (!publication) return fail(409, 'La libreta no está publicada.', 'REPORT_NOT_PUBLISHED');
  // Como el backend: quien no estaba matriculado al publicar no tiene libreta de ese bimestre.
  if (!publication.enrollmentIds.includes(current.enrollmentId)) return fail(404, 'La libreta no existe.', 'REPORT_NOT_FOUND');
  return report(store, current.student.studentId, bimesterId);
}

/** 404 único del backend (MATERIAL_CONTEXT_UNAVAILABLE) para un curso ajeno o un material retirado/ajeno. */
const MATERIAL_UNAVAILABLE = () => fail(404, 'Material o curso no disponible.', 'MATERIAL_CONTEXT_UNAVAILABLE');

/** Curso activo de la sección del alumno con matrícula; null si no existe, es ajeno o no hay matrícula. */
function ownSectionCourse(store: MockStore, raw: string | undefined) {
  const current = enrolled(store);
  const id = positiveInt(raw);
  if (current.reply || id === null) return null;
  return store.sectionCourses.find(sc => sc.id === id && sc.sectionId === current.sectionId && sc.active) ?? null;
}
const isReply = (value: unknown): value is MockReply => typeof value === 'object' && value !== null && 'status' in value;

export const alumnoRoutes: MockRoute[] = [
  {
    method: 'GET', pattern: '/v1/student/me', roles: ESTUDIANTE,
    handler: ({ store }) => {
      const s = store.students.find(x => x.studentId === DEMO_STUDENT_ID);
      if (!s || s.sectionId === null || s.level === null || s.grade === null) return fail(404, 'La cuenta no tiene matrícula vigente.', 'STUDENT_NOT_ENROLLED');
      return ok({
        studentId: s.studentId, studentCode: s.studentCode, fullName: studentFullName(s), academicPeriodId: s.academicPeriodId, academicPeriodName: s.academicPeriodName,
        sectionId: s.sectionId, sectionName: s.sectionName, level: s.level, grade: s.grade,
      });
    },
  },
  {
    method: 'GET', pattern: '/v1/student/schedule', roles: ESTUDIANTE,
    handler: ({ store }) => {
      const current = enrolled(store);
      if (current.reply) return current.reply;
      return ok(scheduleBlocks(store, current.sectionId));
    },
  },
  {
    method: 'GET', pattern: '/v1/student/section-courses', roles: ESTUDIANTE,
    handler: ({ store }) => {
      const current = enrolled(store);
      if (current.reply) return current.reply;
      const courses: StudentSectionCourse[] = store.sectionCourses.filter(sc => sc.sectionId === current.sectionId && sc.active).map(sc => {
        const course = store.courses.find(c => c.id === sc.courseId)!;
        const teacher = store.teachers.find(t => t.id === sc.teacherId);
        return {
          sectionCourseId: sc.id, courseId: course.id, code: course.code, name: course.name, weeklyHours: course.weeklyHours,
          teacherId: teacher?.id ?? null, teacherName: teacher?.fullName ?? null,
        };
      });
      return ok(courses);
    },
  },
  {
    // BACK #183: solo materiales PUBLICADOS de un curso de la sección del alumno; sin paginación ni filtros.
    method: 'GET', pattern: '/v1/student/section-courses/:sectionCourseId/materials', roles: ESTUDIANTE,
    handler: ({ store, params }) => {
      const sc = ownSectionCourse(store, params.sectionCourseId);
      if (!sc) return MATERIAL_UNAVAILABLE();
      return ok(store.materials.filter(m => m.sectionCourseId === sc.id && m.status === 'PUBLICADO')
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)));
    },
  },
  {
    method: 'POST', pattern: '/v1/student/section-courses/:sectionCourseId/materials/:materialId/download-url', roles: ESTUDIANTE,
    handler: ({ store, params }) => {
      const sc = ownSectionCourse(store, params.sectionCourseId);
      const material = sc && store.materials.find(m => m.id === positiveInt(params.materialId) && m.sectionCourseId === sc.id && m.status === 'PUBLICADO');
      return material ? ok({ url: mockJustificationAttachmentUrl(), expiresInSeconds: 300 }) : MATERIAL_UNAVAILABLE();
    },
  },
  {
    method: 'GET', pattern: '/v1/student/attendance', roles: ESTUDIANTE,
    handler: ({ store, query }: MockRequest) => {
      const current = enrolled(store);
      if (current.reply) return current.reply;
      if (query.from === undefined || query.to === undefined || !isDay(query.from) || !isDay(query.to)) return fail(400, 'Las fechas no son válidas.', 'VALIDATION_ERROR');
      if (query.from > query.to) return fail(400, 'El rango de fechas no es válido.', 'DATE_RANGE_INVALID');
      if (!validRange(query.from, query.to)) return fail(400, 'El rango supera 92 días.', 'DATE_RANGE_TOO_LONG');
      const records: StudentAttendanceRecord[] = attendanceSessions(store, current.sectionId, current.enrollmentId, query.from, query.to).map(session => {
        const last = session.status === 'PRESENTE' ? null : latestJustification(store, session.attendanceId);
        return {
          date: session.date, courseName: session.courseName, startTime: session.startTime, endTime: session.endTime, status: session.status,
          attendanceId: session.attendanceId, justified: last?.status === 'APROBADA', justification: last ? { id: last.id, status: last.status } : null,
        };
      });
      records.sort((a, b) => b.date.localeCompare(a.date) || a.startTime.localeCompare(b.startTime));
      const count = (s: StudentAttendanceRecord['status']) => records.filter(r => r.status === s).length;
      return ok({
        studentId: current.student.studentId, from: query.from, to: query.to,
        summary: { total: records.length, present: count('PRESENTE'), late: count('TARDANZA'), absent: count('INASISTENCIA') }, records,
      });
    },
  },
  {
    method: 'GET', pattern: '/v1/student/bimesters/published', roles: ESTUDIANTE,
    handler: ({ store }) => {
      const current = enrolled(store);
      if (current.reply) return current.reply;
      return ok(publishedFor(store, current.enrollmentId).map(({ p, b }) => ({
        bimesterId: b.id, number: b.number, name: b.name, academicPeriodId: b.academicPeriodId,
        academicPeriodName: store.periods.find(x => x.id === b.academicPeriodId)!.name, publishedAt: p.publishedAt, revision: p.revision,
      })), 200, { 'cache-control': 'no-store' });
    },
  },
  {
    method: 'GET', pattern: '/v1/student/bimesters/:bimesterId/report', roles: ESTUDIANTE,
    handler: request => {
      const result = publishedReportFor(request);
      return isReply(result) ? result : ok(result, 200, { 'cache-control': 'no-store' });
    },
  },
  {
    method: 'GET', pattern: '/v1/student/bimesters/:bimesterId/report.pdf', roles: ESTUDIANTE,
    handler: request => {
      const result = publishedReportFor(request);
      if (isReply(result)) return result;
      const pdf = buildMiniPdf([
        'CORAULA - Libreta de notas (MODO SIMULADO)', result.student.fullName, `${result.period.name} - ${result.bimester.name}`, '',
        ...result.courses.map(c => `${c.name}: ${c.grade ?? 'Sin nota'}`),
      ]);
      const code = (result.student.code ?? 'alumno').replace(/[^A-Za-z0-9_-]/g, '') || 'alumno';
      return ok(new Blob([pdf as BlobPart], { type: 'application/pdf' }), 200, {
        'content-type': 'application/pdf', 'content-disposition': `attachment; filename="libreta-${code}-${result.bimester.number}.pdf"`, 'cache-control': 'no-store',
      });
    },
  },
];
