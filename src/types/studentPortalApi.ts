// Contrato: docs/student-portal.md del backend (#140). Todas las rutas son `GET /api/v1/student/...`: la identidad sale del JWT.
// Los tipos de horario, asistencia y libreta son los mismos del backend para el apoderado: se reexportan sin duplicarlos.
import type { SchoolDay } from './scheduleApi';
export type { SchoolDay, ScheduleResponse as StudentScheduleBlock } from './scheduleApi';

/** Días escolares del contrato (LUNES a VIERNES, sin sábado), en orden de semana. Origen único para el servicio y los adaptadores. */
export const SCHOOL_DAYS: readonly SchoolDay[] = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];
export type {
  GuardianAttendanceRecord as StudentAttendanceRecord,
  GuardianAttendanceResponse as StudentAttendanceResponse,
} from './guardianAttendanceApi';
export type {
  GuardianReportPdf as StudentReportPdf,
  GuardianBimesterReport as StudentBimesterReport,
  GuardianPublishedBimester as StudentPublishedBimester,
} from './guardianReportApi';

/** `GET /api/v1/student/section-courses` (StudentSectionCourseView): curso de la sección propia con docente opcional. */
export interface StudentSectionCourse {
  sectionCourseId: number;
  courseId: number;
  code: string;
  name: string;
  weeklyHours: number;
  teacherId: number | null;
  teacherName: string | null;
}
