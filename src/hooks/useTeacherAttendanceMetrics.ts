'use client';

import { useCallback, useEffect, useState } from 'react';
import { toAttendanceMetricsView, type AttendanceMetricsView } from '@/adapters/teacherAttendanceMetricsAdapter';
import { teacherAttendanceMetricsFailure, teacherAttendanceService } from '@/services/teacher/teacherAttendanceService';

export type TeacherAttendanceMetricsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; view: AttendanceMetricsView }
  /** La sesión no está abierta (409): es informativo, no un error. */
  | { status: 'closed' }
  | { status: 'error'; message: string };

export interface UseTeacherAttendanceMetrics {
  state: TeacherAttendanceMetricsState;
  /** Vuelve a consultar («Reintentar»). */
  reload: () => void;
}

type Result = { key: string; state: TeacherAttendanceMetricsState };

/**
 * Métricas de lecturas del lector de una sesión de asistencia (FRONT #184). No llama al backend sin sesión (`scheduleId` nulo), sin
 * fecha o sin permiso (`attendanceMetrics.read`). Cancela las consultas obsoletas.
 * Un 409 de sesión cerrada produce `closed`; 403, 404, 400 y fallos de red producen `error`.
 * DECISION(#184): sin sondeo. La consulta se repite al cambiar curso, sesión o fecha, o con «Reintentar».
 */
export function useTeacherAttendanceMetrics(sectionCourseId: number | null, scheduleId: number | null, date: string, canRead = true): UseTeacherAttendanceMetrics {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const enabled = canRead && sectionCourseId !== null && scheduleId !== null && Boolean(date);
  const key = `${sectionCourseId}|${scheduleId}|${date}|${revision}`;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    teacherAttendanceService.getMetrics(sectionCourseId, scheduleId, date, controller.signal)
      .then(metrics => { if (!controller.signal.aborted) setResult({ key, state: { status: 'ready', view: toAttendanceMetricsView(metrics) } }); })
      .catch(error => {
        if (controller.signal.aborted) return;
        const failure = teacherAttendanceMetricsFailure(error);
        setResult({ key, state: failure.kind === 'closed' ? { status: 'closed' } : { status: 'error', message: failure.message } });
      });
    return () => controller.abort();
  }, [enabled, sectionCourseId, scheduleId, date, key]);

  const reload = useCallback(() => setRevision(n => n + 1), []);
  const state: TeacherAttendanceMetricsState = !enabled ? { status: 'idle' } : result?.key === key ? result.state : { status: 'loading' };
  return { state, reload };
}
