import React from 'react';
import { Calendar01Icon, CheckmarkCircle01Icon, Clock01Icon, Alert01Icon, CancelCircleIcon, ArrowLeft01Icon, ArrowRight01Icon } from 'hugeicons-react';
import { sessionDetail, sessionsLabel, type StudentDayCell, type StudentWeek } from '@/adapters/studentAttendanceAdapter';

interface CalendarioAsistenciaAlumnoProps {
  weeks: StudentWeek[];
  /** «noviembre de 2026». */
  mesActual: string;
  onPrevMes: () => void;
  onNextMes: () => void;
  canPrev: boolean;
  canNext: boolean;
  /** Reemplaza la cuadrícula (mes sin sesiones o filtro sin resultados) sin quitar la navegación del mes. */
  vacio?: React.ReactNode;
}

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const CELDA: Record<StudentDayCell['kind'], string> = {
  fin_semana: 'bg-slate-50 border border-slate-100',
  futuro: 'bg-white border border-line/50',
  sin_registro: 'bg-white border border-line/50',
  presente: 'bg-success/30 border border-success',
  tardanza: 'bg-accent-soft/30 border border-accent-soft',
  inasistencia: 'bg-accent-soft/60 border border-accent/40',
  justificada: 'bg-slate-50 border border-line',
};

function Contenido({ celda }: { celda: StudentDayCell }) {
  const n = sessionsLabel(celda.sessions.length);
  switch (celda.kind) {
    case 'presente':
      return (
        <div className="flex flex-col items-center justify-center mt-2">
          <span className="text-[12px] font-black text-success-ink">{n}</span>
          <CheckmarkCircle01Icon size={14} className="text-success-ink mt-1" />
        </div>
      );
    case 'tardanza':
      return (
        <div className="flex flex-col items-center justify-center mt-2">
          <span className="text-[12px] font-black text-accent">{n}</span>
          <Clock01Icon size={14} className="text-accent mt-1" />
        </div>
      );
    case 'inasistencia':
      return (
        <div className="flex flex-col items-center justify-center mt-2">
          <span className="text-[12px] font-black text-accent">{n}</span>
          <CancelCircleIcon size={14} className="text-accent mt-1" />
        </div>
      );
    case 'justificada':
      return (
        <div className="flex flex-col items-center justify-center mt-2 opacity-60">
          <span className="text-[12px] font-bold text-muted">{n}</span>
          <Alert01Icon size={14} className="text-muted mt-1" />
        </div>
      );
    default:
      return null;
  }
}

export function CalendarioAsistenciaAlumno({ weeks, mesActual, onPrevMes, onNextMes, canPrev, canNext, vacio }: CalendarioAsistenciaAlumnoProps) {
  const celdas = weeks.flat();
  return (
    <div className="bg-white border border-line rounded-xl shadow-xs flex flex-col h-full">
      <div className="p-3 border-b border-line flex items-center justify-between bg-slate-50/50 rounded-t-xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onPrevMes}
            disabled={!canPrev}
            aria-label="Mes anterior"
            className="p-1 rounded-md text-muted hover:bg-line hover:text-ink disabled:opacity-30 transition-colors"
          >
            <ArrowLeft01Icon size={16} />
          </button>

          <h3 className="text-[11px] font-black text-ink uppercase tracking-wider flex items-center gap-2 min-w-[120px] justify-center">
            <Calendar01Icon size={14} className="text-accent" />
            {mesActual}
          </h3>

          <button
            type="button"
            onClick={onNextMes}
            disabled={!canNext}
            aria-label="Mes siguiente"
            className="p-1 rounded-md text-muted hover:bg-line hover:text-ink disabled:opacity-30 transition-colors"
          >
            <ArrowRight01Icon size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[8px] font-bold">
          <span className="flex items-center gap-1 text-success-ink"><span className="w-2 h-2 rounded-full bg-success-ink" /> Presente</span>
          <span className="flex items-center gap-1 text-accent"><span className="w-2 h-2 rounded-full bg-accent-soft" /> Tardanza</span>
          <span className="flex items-center gap-1 text-accent"><span className="w-2 h-2 rounded-full bg-accent" /> Inasistencia</span>
          <span className="flex items-center gap-1 text-muted"><span className="w-2 h-2 rounded-full bg-line" /> Justificada</span>
        </div>
      </div>

      {vacio ? (
        <div className="p-4 flex-1 flex flex-col justify-center">{vacio}</div>
      ) : (
        <div className="p-4 flex-1 flex flex-col">
          <div className="grid grid-cols-7 gap-2 mb-2">
            {DIAS_SEMANA.map(d => (
              <div key={d} className="text-center text-[10px] font-black text-muted uppercase tracking-widest">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2 flex-1 min-h-[400px]">
            {celdas.map((celda, i) => {
              if (!celda) return <div key={`vacio-${i}`} className="bg-slate-50/30 rounded-xl" />;
              const conSesiones = celda.sessions.length > 0;
              return (
                <div
                  key={celda.day}
                  role="group"
                  tabIndex={conSesiones ? 0 : undefined}
                  aria-label={celda.label}
                  className={`group relative rounded-xl p-2 flex flex-col items-center hover:shadow-sm focus-visible:outline-2 focus-visible:outline-accent transition-all duration-200 min-h-[80px] ${CELDA[celda.kind]}`}
                >
                  <span className={`text-[12px] font-bold ${
                    celda.kind === 'fin_semana' ? 'text-muted/60' :
                    !conSesiones ? 'text-gray-300' : 'text-ink'
                  }`}>{celda.day}</span>
                  <Contenido celda={celda} />

                  {conSesiones && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-1 py-1 rounded-md bg-black/70 backdrop-blur-sm opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                    >
                      {celda.sessions.map((s, j) => (
                        <p key={j} className="text-[9px] text-white text-center font-medium px-1">{sessionDetail(s)}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
