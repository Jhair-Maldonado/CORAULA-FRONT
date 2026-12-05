'use client';

import React from 'react';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { AlumnoFilterBar } from '@/components/alumno/AlumnoFilterBar';
import { useStudentProfile } from '@/components/alumno/StudentProfileContext';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { CardSkeleton, TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Clock, MapPin, Sparkles } from 'lucide-react';
import { SCHOOL_DAYS, SCHOOL_DAY_SHORT } from '@/adapters/studentScheduleAdapter';
import { useStudentSchedule } from '@/hooks/useStudentSchedule';

const HEADER_CELL = 'p-2.5 text-[10px] font-bold text-muted uppercase tracking-wider text-center';

const ScheduleSkeleton = () => (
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

function ScheduleContent({ clock }: StudentViewProps) {
  const { student, view } = useStudentProfile();
  const { state, reload } = useStudentSchedule(student, { clock });
  const periodName = student?.academicPeriodName ?? 'Sin dato';

  if (state.status === 'loading') return <ScheduleSkeleton />;
  if (state.status === 'error') {
    return <ErrorState title="No pudimos cargar tu horario" message={state.message} onRetry={reload} />;
  }

  const { rows, shiftLabel, outlook, empty } = state.data;
  const featured = outlook.featured;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <AlumnoHeader
        eyebrow="Programación Académica"
        title="Horario Semanal de Clases"
        subtitle={`Distribución horaria para ${view.sectionLabel}`}
      />

      {/* Filter Bar */}
      <AlumnoFilterBar
        filters={[{ label: 'Periodo', value: periodName }]}
        badgeText={shiftLabel ?? 'Sin horario'}
        badgeVariant="accent"
      />

      {empty && (
        <EmptyState
          icon={<Clock className="w-7 h-7" />}
          title="Tu sección aún no tiene horario publicado"
          description="Cuando Secretaría publique el horario de tu sección, aparecerá aquí."
        />
      )}

      {/* Content Columns: Schedule Grid + Next Class Card */}
      {!empty && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Table Card (8 cols) */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-line shadow-xs flex flex-col h-full">
            <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-ink">
                  Distribución de Bloques de Clase
                </h3>
                <p className="text-[11px] text-muted font-medium mt-0.5">
                  Horario oficial · {view.sectionLabel}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto p-4 flex-1">
              <div className="border border-line rounded-xl overflow-hidden h-full flex flex-col">
                <table className="w-full text-left min-w-[500px] h-full flex-1">
                  <thead>
                    <tr className="bg-slate-50 border-b border-line">
                      <th className={`${HEADER_CELL} w-20 border-r border-line`}>Hora</th>
                      {SCHOOL_DAYS.map((day, i) => (
                        <th key={day} className={`${HEADER_CELL} ${i < SCHOOL_DAYS.length - 1 ? 'border-r border-line' : ''}`}>{SCHOOL_DAY_SHORT[day]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-[11px] font-medium text-ink">
                    {rows.map((row, rIdx) => {
                      // Alternar colores pastel por bloque
                      const bgClass = rIdx % 2 === 0 ? 'bg-green-50/50' : 'bg-blue-50/50';

                      return (
                        <tr key={row.startTime} className={`border-b border-line h-20 ${bgClass}`}>
                          <td className="p-2 text-[10px] font-bold text-muted text-center border-r border-line bg-white">
                            {row.startTime}
                          </td>
                          {row.cells.map((courses, cIdx) => (
                            <td key={cIdx} className="p-2 text-center border-r border-line hover:bg-white hover:shadow-sm transition-all">
                              <span className="font-bold text-ink">{courses.length > 0 ? courses.join(' / ') : '—'}</span>
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Card: Next Class (4 cols) */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-line shadow-xs flex flex-col h-full overflow-hidden">
            <div className="p-4 border-b border-line bg-slate-50 flex items-center justify-between">
              <h4 className="text-sm font-bold text-ink">Próxima Clase</h4>
              {featured && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-accent bg-accent-soft px-2 py-0.5 rounded-full shadow-sm">
                  <Sparkles className="w-3 h-3" /> {featured.badge}
                </span>
              )}
            </div>

            <div className="p-5 flex flex-col gap-5 flex-1 overflow-y-auto">
              {featured && (
                <div className="bg-accent-soft/40 border border-rose-200 rounded-xl p-4 flex flex-col gap-2 relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-1 h-full bg-accent" />
                  <span className="text-xl font-black text-accent leading-none mb-1">
                    {featured.item.courseName}
                  </span>
                  <span className="text-xs text-ink font-bold">
                    {featured.item.teacherLabel}
                  </span>
                  <div className="flex flex-col gap-1.5 mt-1 text-[11px] font-medium text-muted">
                    <span className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-accent" />
                      {featured.item.timeLabel}
                    </span>
                    {featured.item.classroom && (
                      <span className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-accent" />
                        {featured.item.classroom}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="h-px w-full bg-line" />

              {/* Siguientes Clases */}
              <div>
                <h5 className="text-[11px] font-bold text-ink mb-3 uppercase tracking-wider text-center">
                  Siguientes Clases
                </h5>
                <div className="flex flex-col gap-2">
                  {outlook.laterToday.length === 0 && (
                    <p className="text-xs text-muted text-center py-2">No hay más clases hoy</p>
                  )}
                  {outlook.laterToday.map((item) => (
                    <div key={item.key} className="flex items-center justify-between p-2.5 rounded-lg border border-line hover:border-gray-300 transition-colors bg-white">
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-ink">{item.courseName}</span>
                        <span className="text-[10px] text-muted">{item.teacherLabel}</span>
                      </div>
                      <span className="text-[10px] font-bold text-ink bg-slate-100 px-2 py-1 rounded">{item.startTime}</span>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VistaHorarioAlumno({ clock }: StudentViewProps = {}) {
  return (
    <StudentProfileGate loading={<ScheduleSkeleton />}>
      <ScheduleContent clock={clock} />
    </StudentProfileGate>
  );
}
