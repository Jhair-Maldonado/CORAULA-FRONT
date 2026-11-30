'use client';

import { useState } from 'react';
import { attendanceRangeOf, clampMonth, monthBounds, monthLabel, monthNavigation, stepMonth, type MonthRef } from '@/adapters/studentAttendanceAdapter';
import { limaToday } from '@/lib/limaClock';
import { studentPortalService } from '@/services/student/studentPortalService';
import type { StudentAttendanceResponse } from '@/types/studentPortalApi';
import type { StudentMeResponse } from '@/types/studentProfileApi';
import { useStudentCard, useStudentClock, type CardState, type StudentClockOptions } from './useStudentCard';

export interface StudentAttendanceMonthState {
  /** Fecha de Lima (`YYYY-MM-DD`). */
  today: string;
  month: MonthRef;
  /** «noviembre de 2026». */
  label: string;
  canPrev: boolean;
  canNext: boolean;
  prev: () => void;
  next: () => void;
  state: CardState<StudentAttendanceResponse>;
  reload: () => void;
}

/**
 * Asistencia del mes elegido (`GET /v1/student/attendance?from=<día 1>&to=<último día u hoy>`), con cancelación al
 * cambiar de mes o al desmontar (`useStudentCard`). Solo consulta con el perfil cargado (`student` no nulo).
 * DECISION(#173): el mes se mueve entre enero del año actual (Lima) y el mes actual; nunca se pide un mes futuro.
 */
export function useStudentAttendanceMonth(student: StudentMeResponse | null, options: StudentClockOptions = {}): StudentAttendanceMonthState {
  const now = useStudentClock(options);
  const today = limaToday(now);
  const current = monthBounds(today).last;
  const [selected, setSelected] = useState<MonthRef | null>(null);
  const month = clampMonth(selected ?? current, today);
  const range = attendanceRangeOf(month, today) ?? { from: today, to: today };
  const studentId = student?.studentId ?? 0;

  const card = useStudentCard(student !== null, 'attendance', signal => (
    studentPortalService.attendance(range.from, range.to, studentId, signal)
  ), `${range.from}|${range.to}`);

  const prev = () => setSelected(stepMonth(month, -1, today));
  const next = () => setSelected(stepMonth(month, 1, today));
  return { today, month, label: monthLabel(month.year, month.month), ...monthNavigation(month, today), prev, next, state: card.state, reload: card.reload };
}
