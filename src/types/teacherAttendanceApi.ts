import type { JustificationStatus } from '@/types/guardianAttendanceApi';

export type TeacherAttendanceStatus = 'PRESENTE' | 'TARDANZA' | 'INASISTENCIA';

export type TeacherContingencyCause =
  | 'LECTOR_NO_DISPONIBLE'
  | 'FALLA_CONECTIVIDAD'
  | 'HUELLA_NO_RECONOCIDA'
  | 'CAIDA_SISTEMA';

export interface TeacherAttendanceResponse {
  sectionCourseId: number;
  courseName: string;
  grade: number;
  sectionName: string;
  date: string;
  sessions: TeacherAttendanceSessionResponse[];
}

export interface TeacherAttendanceSessionResponse {
  scheduleId: number;
  startTime: string;
  endTime: string;
  classroom: string | null;
  totalStudents: number;
  presentCount: number;
  lateCount: number;
  absenceCount: number;
  pendingCount: number;
  students: TeacherAttendanceStudentResponse[];
}

export interface TeacherAttendanceStudentResponse {
  enrollmentId: number;
  studentId: number;
  studentCode: string | null;
  fullName: string;
  attendanceId: number | null;
  status: TeacherAttendanceStatus | null;
  /** Justificación vigente de la fila. Con APROBADA el backend rechaza el cambio con 409. */
  justificationStatus?: JustificationStatus | null;
}

export interface SaveTeacherAttendanceRequest {
  records: { enrollmentId: number; status: TeacherAttendanceStatus }[];
  reason?: string;
  contingencyCause?: TeacherContingencyCause;
}

/**
 * Respuesta de `GET /api/v1/teacher/section-courses/{id}/attendance/metrics?scheduleId=&date=` (FRONT #184).
 * Sin intentos: `attempts` y `failures` en 0 y el resto en `null`. Metas del backend: fallos < 2,0 % y p95 <= 2000 ms.
 */
export interface TeacherAttendanceMetricsResponse {
  scheduleId: number;
  date: string;
  attempts: number;
  failures: number;
  failurePercent: number | null;
  failureTargetMet: boolean | null;
  latencyP95Ms: number | null;
  latencyTargetMet: boolean | null;
}
