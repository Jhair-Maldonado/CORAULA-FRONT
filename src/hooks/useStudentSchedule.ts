'use client';

import { useMemo } from 'react';
import { buildScheduleOutlook, buildScheduleRows, scheduleShiftLabel, type ScheduleOutlook, type ScheduleRow } from '@/adapters/studentScheduleAdapter';
import { limaMinutes, limaToday } from '@/lib/limaClock';
import { studentPortalService } from '@/services/student/studentPortalService';
import type { StudentMeResponse } from '@/types/studentProfileApi';
import { useStudentCard, useStudentClock, type CardState, type StudentClockOptions } from './useStudentCard';

export interface StudentScheduleData {
  rows: ScheduleRow[];
  /** «Horario 08:00 – 14:00»; `null` si no hay bloques. */
  shiftLabel: string | null;
  outlook: ScheduleOutlook;
  empty: boolean;
}

export interface StudentScheduleState {
  state: CardState<StudentScheduleData>;
  reload: () => void;
}

/**
 * Horario semanal propio (`GET /v1/student/schedule`) con la clase actual y la siguiente calculadas con el reloj de Lima
 * (se refresca cada minuto). Solo consulta cuando el perfil ya cargó (`student` no nulo).
 */
export function useStudentSchedule(student: StudentMeResponse | null, options: StudentClockOptions = {}): StudentScheduleState {
  const now = useStudentClock(options);
  const card = useStudentCard(student !== null, 'schedule', signal => studentPortalService.schedule(signal));
  const today = limaToday(now);
  const minutes = limaMinutes(now);
  const cardState = card.state;
  const state = useMemo<CardState<StudentScheduleData>>(() => {
    if (cardState.status !== 'ready') return cardState;
    const blocks = cardState.data;
    return {
      status: 'ready',
      data: { rows: buildScheduleRows(blocks), shiftLabel: scheduleShiftLabel(blocks), outlook: buildScheduleOutlook(blocks, today, minutes), empty: blocks.length === 0 },
    };
  }, [cardState, today, minutes]);
  return { state, reload: card.reload };
}
