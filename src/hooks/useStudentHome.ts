'use client';

import { useMemo } from 'react';
import { courseGradePoints, currentMonthRange, type CourseGradePoint } from '@/adapters/studentHomeAdapter';
import { buildScheduleOutlook, type ScheduleOutlook } from '@/adapters/studentScheduleAdapter';
import { limaMinutes, limaToday } from '@/lib/limaClock';
import { studentPortalService } from '@/services/student/studentPortalService';
import type { StudentAttendanceResponse, StudentPublishedBimester } from '@/types/studentPortalApi';
import type { StudentMeResponse } from '@/types/studentProfileApi';
import { useStudentCard, useStudentClock, type CardState, type StudentClockOptions } from './useStudentCard';

export interface StudentReports {
  /** Libreta publicada más reciente; `null` si no hay ninguna. */
  latest: StudentPublishedBimester | null;
  points: CourseGradePoint[];
}

export interface StudentHomeState {
  /** Fecha de Lima (`YYYY-MM-DD`). */
  today: string;
  schedule: CardState<{ outlook: ScheduleOutlook; empty: boolean }>;
  attendance: CardState<StudentAttendanceResponse>;
  reports: CardState<StudentReports>;
  courses: CardState<number>;
  /** Cada consulta se reintenta por separado. */
  reload: { schedule: () => void; attendance: () => void; reports: () => void; courses: () => void };
}

/**
 * Datos del inicio del alumno: horario, asistencia del mes (día 1 a hoy en Lima), última libreta publicada y conteo de cursos.
 * Las cuatro consultas arrancan a la vez y son independientes: si una falla, las demás se muestran y solo esa se reintenta.
 * Con `student` nulo (perfil sin cargar o sin matrícula) no se pide nada.
 */
export function useStudentHome(student: StudentMeResponse | null, options: StudentClockOptions = {}): StudentHomeState {
  const now = useStudentClock(options);
  const today = limaToday(now);
  const minutes = limaMinutes(now);
  const enabled = student !== null;
  const studentId = student?.studentId ?? 0;

  const scheduleCard = useStudentCard(enabled, 'schedule', signal => studentPortalService.schedule(signal));
  const attendanceCard = useStudentCard(enabled, 'attendance', signal => {
    const { from, to } = currentMonthRange(today);
    return studentPortalService.attendance(from, to, studentId, signal);
  }, today);
  const reportsCard = useStudentCard<StudentReports>(enabled, 'report', async signal => {
    const published = await studentPortalService.publishedBimesters(signal);
    const latest = published[0] ?? null;
    if (!latest) return { latest: null, points: [] };
    return { latest, points: courseGradePoints(await studentPortalService.report(latest.bimesterId, studentId, signal)) };
  });
  const coursesCard = useStudentCard(enabled, 'sectionCourses', async signal => (await studentPortalService.sectionCourses(signal)).length);

  const schedule = useMemo<StudentHomeState['schedule']>(() => {
    const state = scheduleCard.state;
    if (state.status !== 'ready') return state;
    return { status: 'ready', data: { outlook: buildScheduleOutlook(state.data, today, minutes), empty: state.data.length === 0 } };
  }, [scheduleCard.state, today, minutes]);

  return {
    today, schedule, attendance: attendanceCard.state, reports: reportsCard.state, courses: coursesCard.state,
    reload: { schedule: scheduleCard.reload, attendance: attendanceCard.reload, reports: reportsCard.reload, courses: coursesCard.reload },
  };
}
