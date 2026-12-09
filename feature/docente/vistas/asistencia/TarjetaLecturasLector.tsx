'use client';

import { AlertTriangle, CheckCircle2, Clock, Activity } from 'lucide-react';
import { useTeacherAttendanceMetrics } from '@/hooks/useTeacherAttendanceMetrics';
import type { MetricLine } from '@/adapters/teacherAttendanceMetricsAdapter';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

function Metric({ line }: { line: MetricLine }) {
  return <div className="min-w-0">
    <span className="text-[10px] font-bold text-muted uppercase tracking-wider block">{line.label}</span>
    <div className="flex flex-wrap items-center gap-2 mt-0.5">
      <span className="text-sm font-extrabold text-ink break-words">{line.value}</span>
      {line.chip && <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${line.met ? 'bg-success text-success-ink border-success-ink/30' : 'bg-white text-warning-ink border-warning-ink/30'}`}>
        {line.met ? <CheckCircle2 size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}{line.chip}</span>}
    </div>
    {line.chip && <span className="text-[11px] text-muted block mt-0.5">{line.target}</span>}
  </div>;
}

/**
 * Tarjeta «Lecturas del lector» de la sesión de asistencia (FRONT #184). Muestra intentos, fallos y tiempo de respuesta con su
 * cumplimiento de metas, tal como los calcula el backend. Sin sesión seleccionada no consulta. Un 409 (sesión no abierta) es
 * informativo; el resto de fallos muestran «Reintentar».
 */
export default function TarjetaLecturasLector({ sectionCourseId, scheduleId, date, canRead }: {
  sectionCourseId: number; scheduleId: number | null; date: string; canRead: boolean;
}) {
  const { state, reload } = useTeacherAttendanceMetrics(sectionCourseId, scheduleId, date, canRead);
  if (!canRead || state.status === 'idle') return null;

  return <section aria-label="Lecturas del lector" aria-busy={state.status === 'loading'} className="bg-white p-4 rounded-xl border border-line shadow-xs">
    <div className="flex items-center gap-3 mb-3">
      <span className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0"><Activity size={18} aria-hidden="true" /></span>
      <h2 className="text-sm font-bold text-ink">Lecturas del lector</h2>
    </div>
    {state.status === 'loading' && <p role="status" className="text-xs text-muted flex items-center gap-2"><Clock size={16} aria-hidden="true" className="text-accent" />Cargando lecturas del lector...</p>}
    {state.status === 'closed' && <p role="status" className="text-xs text-muted">La sesión no está abierta, por eso aún no hay lecturas del lector para mostrar.</p>}
    {state.status === 'error' && <div role="alert" className="text-xs text-ink">
      <p>{state.message}</p>
      <button type="button" onClick={reload} className={`mt-3 min-h-10 px-3 py-2 bg-white border border-line rounded-lg font-bold text-xs text-ink ${focus}`}>Reintentar</button>
    </div>}
    {state.status === 'ready' && (state.view.empty
      ? <p role="status" className="text-xs text-muted">{state.view.readingsLabel}</p>
      : <div className="flex flex-col gap-3">
        <p className="text-sm font-bold text-ink">{state.view.readingsLabel}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Metric line={state.view.failures} /><Metric line={state.view.latency} /></div>
      </div>)}
  </section>;
}
