'use client';

import type { GraduationRowView } from '@/adapters/studentGraduationAdapter';
import { secondaryButtonClass } from '../../secciones/sectionUi';

/**
 * Alumnos de 5.º de secundaria que no participan en el egreso, con su motivo (FRONT #202). Quien tiene la matrícula sin finalizar
 * se puede finalizar desde aquí (`enrollment.complete`), uno por uno o todos los pendientes.
 * Las matrículas de otros grados solo se cuentan: nunca se nombran.
 */
export default function ExcludedStudents({ rows, pending, otherGradesLabel, canComplete, disabled, onFinalizeOne, onFinalizeAll }: {
  rows: GraduationRowView[]; pending: GraduationRowView[]; otherGradesLabel: string | null; canComplete: boolean; disabled: boolean;
  onFinalizeOne: (row: GraduationRowView) => void; onFinalizeAll: () => void;
}) {
  return <section aria-labelledby="graduation-excluded" className="bg-white rounded-2xl border border-line shadow-sm overflow-hidden">
    <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
      <h2 id="graduation-excluded" className="text-sm font-bold text-ink">No participan en el egreso ({rows.length})</h2>
      {canComplete && pending.length > 0 && <button type="button" disabled={disabled} onClick={onFinalizeAll} className={secondaryButtonClass}>Finalizar todas las pendientes ({pending.length})</button>}
    </div>
    {rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-xs">
      <caption className="sr-only">Alumnos de 5.º de secundaria que no participan en el egreso</caption>
      <thead className="bg-neutral/40 text-muted uppercase text-[10px] tracking-wider"><tr>
        {['Alumno', 'Sección', 'Motivo', ...(canComplete && pending.length > 0 ? ['Acciones'] : [])].map(title => <th scope="col" key={title} className="p-4 border-b border-line">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-line">
        {rows.map(row => <tr key={row.enrollmentId}>
          <th scope="row" className="p-4 font-bold text-ink break-words">{row.name}</th>
          <td className="p-4 whitespace-nowrap">{row.sectionLabel}</td>
          <td className="p-4">{row.reasonLabel}</td>
          {canComplete && pending.length > 0 && <td className="p-4">
            {row.reason === 'ENROLLMENT_NOT_COMPLETED' && <button type="button" aria-label={`Finalizar matrícula de ${row.name}`} disabled={disabled} onClick={() => onFinalizeOne(row)} className={secondaryButtonClass}>Finalizar matrícula</button>}
          </td>}
        </tr>)}
      </tbody>
    </table></div>}
    {otherGradesLabel && <p className="p-4 text-xs text-muted border-t border-line">{otherGradesLabel}</p>}
  </section>;
}
