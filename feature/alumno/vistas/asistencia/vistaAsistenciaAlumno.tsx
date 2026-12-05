'use client';

import React, { useMemo, useState } from 'react';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { useStudentProfile } from '@/components/alumno/StudentProfileContext';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { CardSkeleton, TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { ShieldCheck } from 'lucide-react';
import {
  ATTENDANCE_FILTER_OPTIONS, buildStudentMonth, filterRecords, presentOfTotalLabel, sessionsLabel, summarize, type AttendanceFilter,
} from '@/adapters/studentAttendanceAdapter';
import { useStudentAttendanceMonth } from '@/hooks/useStudentAttendanceMonth';
import { CalendarioAsistenciaAlumno } from './calendarioAsistenciaAlumno';

const AttendanceSkeleton = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8">
        <TableSkeleton rows={5} />
      </div>
      <div className="lg:col-span-4">
        <CardSkeleton />
      </div>
    </div>
  </div>
);

/** `clock` es el reloj inyectable de las pruebas; en producción se usa la hora real. */
interface StudentViewProps { clock?: () => Date }

function AttendanceContent({ clock }: StudentViewProps) {
  const { student } = useStudentProfile();
  const month = useStudentAttendanceMonth(student, { clock });
  const [filter, setFilter] = useState<AttendanceFilter>('all');
  const { state } = month;
  const attendance = state.status === 'ready' ? state.data : null;

  const summary = useMemo(() => summarize(attendance), [attendance]);
  const filtered = useMemo(() => (attendance ? filterRecords(attendance.records, filter) : []), [attendance, filter]);
  const weeks = useMemo(
    () => buildStudentMonth(filtered, month.month.year, month.month.month, month.today),
    [filtered, month.month.year, month.month.month, month.today],
  );

  const sinSesiones = attendance !== null && attendance.records.length === 0;
  const sinResultados = attendance !== null && !sinSesiones && filtered.length === 0;
  // El error y la carga viven dentro de la tarjeta: el encabezado y la navegación de meses se conservan.
  const vacio = state.status === 'loading' ? (
    <CardSkeleton />
  ) : state.status === 'error' ? (
    <ErrorState title="No pudimos cargar tu registro de asistencia" message={state.message} onRetry={month.reload} />
  ) : sinSesiones ? (
    <EmptyState
      title={`Sin sesiones registradas en ${month.label}`}
      description="Cuando haya clases registradas en este mes, aparecerán aquí."
    />
  ) : sinResultados ? (
    <EmptyState
      title="No hay marcaciones para este filtro"
      description="Selecciona otro tipo de evento para consultar tus registros de asistencia."
      actionText="Ver todas las marcaciones"
      onAction={() => setFilter('all')}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <AlumnoHeader
        eyebrow="Registro de Asistencia"
        title="Registro de Asistencia del Alumno"
        subtitle="Seguimiento mensual de tus sesiones de clase y justificaciones"
        actionRight={
          <div className="flex items-center gap-2">
            <label htmlFor="filtro-asistencia" className="text-[10px] font-bold text-muted uppercase tracking-wider hidden sm:block">Tipo de Evento</label>
            <select
              id="filtro-asistencia"
              aria-label="Tipo de evento"
              value={filter}
              onChange={(e) => setFilter(e.target.value as AttendanceFilter)}
              className="text-[11px] font-black text-ink bg-white border border-line rounded-lg px-3 py-1.5 outline-none focus:ring-1 focus:ring-ink transition-all shadow-sm cursor-pointer"
            >
              {ATTENDANCE_FILTER_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        }
      />

      {/* Columns: Calendar Left + Summary Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Content Card (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-ink">
                Historial de Sesiones Diarias
              </h3>
              <p className="text-[11px] text-muted font-medium mt-0.5">
                Estado de asistencia por curso y día de clase
              </p>
            </div>
          </div>

          <div className="mt-2 flex-1">
            <CalendarioAsistenciaAlumno
              weeks={weeks}
              mesActual={month.label}
              onPrevMes={month.prev}
              onNextMes={month.next}
              canPrev={month.canPrev}
              canNext={month.canNext}
              vacio={vacio}
            />
          </div>
        </div>

        {/* Right Card: Summary (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-line shadow-xs flex flex-col overflow-hidden h-fit">
          <div className="p-4 border-b border-line bg-slate-50/50 flex justify-between items-center">
            <h3 className="text-[11px] font-black text-ink uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-muted" />
              Resumen de {month.label}
            </h3>
          </div>

          {summary ? (
            <div className="p-4 flex flex-col gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted font-bold uppercase tracking-wider">Asistencias</span>
                  <span className="font-black text-success-ink bg-success px-2 py-0.5 rounded-full">{sessionsLabel(summary.present)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted font-bold uppercase tracking-wider">Tardanzas Registradas</span>
                  <span className="font-black text-accent bg-accent-soft px-2 py-0.5 rounded-full">{sessionsLabel(summary.late)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted font-bold uppercase tracking-wider">Faltas Justificadas</span>
                  <span className="font-black text-muted bg-neutral px-2 py-0.5 rounded-full">{sessionsLabel(summary.justifiedAbsences)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted font-bold uppercase tracking-wider">Inasistencias</span>
                  <span className="font-black text-muted bg-neutral px-2 py-0.5 rounded-full">{sessionsLabel(summary.absent)}</span>
                </div>
              </div>

              <div className="h-px bg-line w-full" />

              <div className="bg-slate-50 border border-slate-100 rounded-lg p-3">
                <span className="text-[10px] font-black text-muted uppercase tracking-wider block mb-1">
                  Asistencia del mes
                </span>
                <div className="flex items-end gap-2">
                  <div className="text-[20px] font-black text-success-ink leading-none tracking-tight">
                    {summary.total === 0 ? 'Sin sesiones' : presentOfTotalLabel(summary)}
                  </div>
                </div>
              </div>
            </div>
          ) : state.status === 'loading' ? (
            <div className="p-4"><CardSkeleton /></div>
          ) : (
            <p className="p-4 text-[11px] text-muted font-medium">—</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VistaAsistenciaAlumno({ clock }: StudentViewProps) {
  // DECISION(#173): se mantiene la puerta de matrícula; consultar el historial sin matrícula activa queda para un issue de seguimiento (ALUMNO-HISTORIAL-SIN-MATRICULA, por publicar).
  return (
    <StudentProfileGate loading={<AttendanceSkeleton />}>
      <AttendanceContent clock={clock} />
    </StudentProfileGate>
  );
}
