import httpClient from '@/services/httpClient';
import { guardianReportFileName, withJsonErrorBody } from '@/services/padres/guardianReportService';
import {
  GuardianContractError, parseGuardianAttendance, parseGuardianReport, parsePublishedBimesters,
} from '@/lib/guardianContract';
import { SCHOOL_DAYS } from '@/types/studentPortalApi';
import type {
  StudentAttendanceResponse, StudentBimesterReport, StudentPublishedBimester, StudentReportPdf, StudentScheduleBlock, StudentSectionCourse,
} from '@/types/studentPortalApi';

const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

function fail(subject: string): never { throw new GuardianContractError(subject); }
const text = (v: unknown, subject: string): string => (typeof v === 'string' ? v : fail(subject));
const nullableText = (v: unknown, subject: string): string | null => (v === null || v === undefined ? null : text(v, subject));
const nullableId = (v: unknown, subject: string): number | null => (v === null || v === undefined ? null : isId(v) ? v : fail(subject));

function parseSchedule(value: unknown): StudentScheduleBlock[] {
  if (!Array.isArray(value)) return fail('horario');
  return value.map((item): StudentScheduleBlock => {
    if (!isObject(item)) return fail('horario');
    const day = SCHOOL_DAYS.find(d => d === item.day);
    if (!isId(item.id) || !isId(item.sectionCourseId) || !isId(item.sectionId) || !isId(item.courseId) || !day) return fail('horario');
    if (typeof item.startTime !== 'string' || !HOUR.test(item.startTime) || typeof item.endTime !== 'string' || !HOUR.test(item.endTime)) return fail('horario');
    return {
      id: item.id, sectionCourseId: item.sectionCourseId, sectionId: item.sectionId, courseId: item.courseId,
      courseName: text(item.courseName, 'horario'), teacherId: nullableId(item.teacherId, 'horario'), teacherName: nullableText(item.teacherName, 'horario'),
      day, startTime: item.startTime, endTime: item.endTime, classroom: nullableText(item.classroom, 'horario'),
    };
  });
}

function parseSectionCourses(value: unknown): StudentSectionCourse[] {
  if (!Array.isArray(value)) return fail('cursos');
  return value.map((item): StudentSectionCourse => {
    if (!isObject(item) || !isId(item.sectionCourseId) || !isId(item.courseId)) return fail('cursos');
    const weeklyHours = item.weeklyHours;
    if (typeof weeklyHours !== 'number' || !Number.isFinite(weeklyHours) || weeklyHours < 0) return fail('cursos');
    return {
      sectionCourseId: item.sectionCourseId, courseId: item.courseId, code: text(item.code, 'cursos'), name: text(item.name, 'cursos'), weeklyHours,
      teacherId: nullableId(item.teacherId, 'cursos'), teacherName: nullableText(item.teacherName, 'cursos'),
    };
  });
}

/**
 * Lecturas propias del portal del Alumno (`/v1/student/...`, B#140). Ninguna ruta lleva el id del alumno:
 * el backend lo resuelve desde el JWT. Los fallos se lanzan sin envolver (axios o `GuardianContractError`);
 * quien llama los traduce con `studentReadErrorMessage`.
 */
export const studentPortalService = {
  /** `GET /v1/student/schedule`: bloques semanales de la sección (LUNES a VIERNES). 404 `STUDENT_NOT_ENROLLED` sin matrícula activa. */
  async schedule(signal?: AbortSignal): Promise<StudentScheduleBlock[]> {
    return parseSchedule((await httpClient.get<unknown>('/v1/student/schedule', { signal })).data);
  },

  /**
   * `GET /v1/student/attendance?from&to`: una fila por sesión; ambos extremos son obligatorios y el rango admite hasta 92 días.
   * @param expectedStudentId Id del perfil: la respuesta debe ser de ese alumno (solo se compara, no viaja en la URL).
   */
  async attendance(from: string, to: string, expectedStudentId: number, signal?: AbortSignal): Promise<StudentAttendanceResponse> {
    const response = await httpClient.get<unknown>('/v1/student/attendance', { params: { from, to }, signal });
    return parseGuardianAttendance(response.data, { studentId: expectedStudentId, from, to });
  },

  /** `GET /v1/student/bimesters/published`: libretas publicadas, la más reciente primero. */
  async publishedBimesters(signal?: AbortSignal): Promise<StudentPublishedBimester[]> {
    return parsePublishedBimesters((await httpClient.get<unknown>('/v1/student/bimesters/published', { signal })).data);
  },

  /** `GET /v1/student/bimesters/{bimesterId}/report`: última revisión publicada. 404 `REPORT_NOT_FOUND`, 409 `REPORT_NOT_PUBLISHED`. */
  async report(bimesterId: number, expectedStudentId: number, signal?: AbortSignal): Promise<StudentBimesterReport> {
    if (!isId(bimesterId)) throw new GuardianContractError('libreta');
    const response = await httpClient.get<unknown>(`/v1/student/bimesters/${bimesterId}/report`, { signal });
    return parseGuardianReport(response.data, { studentId: expectedStudentId, bimesterId });
  },

  /**
   * `GET /v1/student/bimesters/{bimesterId}/report.pdf`: PDF de la libreta como blob (lleva el JWT; no hay URL pública).
   * Exige 200, blob no vacío y `application/pdf`; el nombre sale de `Content-Disposition` saneado o de `options.fallbackName`.
   * 404 `REPORT_NOT_FOUND` y 409 `REPORT_NOT_PUBLISHED` llegan como Blob JSON y se convierten para que `studentPortalErrorCode`
   * los lea. Quien lo descargue debe liberar el object URL después.
   */
  async reportPdf(bimesterId: number, options: { fallbackName?: string; signal?: AbortSignal } = {}): Promise<StudentReportPdf> {
    if (!isId(bimesterId)) throw new GuardianContractError('libreta en PDF');
    let response;
    try {
      response = await httpClient.get<unknown>(`/v1/student/bimesters/${bimesterId}/report.pdf`, {
        responseType: 'blob', headers: { Accept: 'application/pdf' }, signal: options.signal,
      });
    } catch (error) {
      throw await withJsonErrorBody(error);
    }
    const blob = response.data;
    const type = String(response.headers?.['content-type'] ?? '');
    if (response.status !== 200 || !(blob instanceof Blob) || blob.size === 0 || !/^application\/pdf\b/i.test(type)) {
      throw new GuardianContractError('libreta en PDF');
    }
    const fallback = options.fallbackName ?? `libreta-alumno-${bimesterId}.pdf`;
    return { blob, fileName: guardianReportFileName(response.headers?.['content-disposition'], fallback) };
  },

  /** `GET /v1/student/section-courses`: cursos de la sección propia. 404 `STUDENT_NOT_ENROLLED` sin matrícula activa. */
  async sectionCourses(signal?: AbortSignal): Promise<StudentSectionCourse[]> {
    return parseSectionCourses((await httpClient.get<unknown>('/v1/student/section-courses', { signal })).data);
  },
};
