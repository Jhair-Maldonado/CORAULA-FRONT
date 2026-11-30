'use client';

import EtiquetaJustificacion from '@/components/attendance/EtiquetaJustificacion';
import SelectorEstadoAsistencia from '@/components/attendance/SelectorEstadoAsistencia';
import { ATTENDANCE_LOCKED_HELP } from '@/lib/attendanceDraft';
import type { JustificationStatus } from '@/types/guardianAttendanceApi';
import type { TeacherAttendanceStatus } from '@/types/teacherAttendanceApi';

/** Fila del modal de asistencia: número, nombre, etiqueta de justificación y selector P / T / F (deshabilitado con la justificación aprobada). */
export default function FilaAlumnoModalAsistencia({ index, enrollmentId, fullName, status, justificationStatus, onChange }: {
  index: number;
  enrollmentId: number;
  fullName: string;
  status: TeacherAttendanceStatus;
  justificationStatus: JustificationStatus | null | undefined;
  onChange: (status: TeacherAttendanceStatus) => void;
}) {
  const locked = justificationStatus === 'APROBADA';
  const helpId = `modal-bloqueo-asistencia-${enrollmentId}`;
  return (
    <div className="px-3.5 py-2.5 rounded-xl border border-line bg-white hover:bg-neutral/15 transition-colors flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="text-xs font-bold text-muted w-5 text-right shrink-0">{index + 1}.</span>
        <div className="min-w-0 flex flex-col items-start gap-1">
          <span className="font-semibold text-xs sm:text-sm text-ink truncate max-w-full">{fullName}</span>
          <EtiquetaJustificacion status={justificationStatus} />
          {locked && <span id={helpId} className="text-[11px] text-muted">{ATTENDANCE_LOCKED_HELP}</span>}
        </div>
      </div>
      <SelectorEstadoAsistencia studentName={fullName} status={status} disabled={locked} describedBy={locked ? helpId : undefined} onChange={onChange} />
    </div>
  );
}
