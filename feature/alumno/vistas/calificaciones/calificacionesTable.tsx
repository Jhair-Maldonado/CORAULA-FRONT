// feature/alumno/vistas/calificaciones/calificacionesTable.tsx
import React from 'react';
import type { CourseRow, GradeCell } from '@/adapters/studentReportAdapter';

interface CalificacionesTableProps {
  rows: CourseRow[];
  /** Nombre del bimestre mostrado, p. ej. «III Bimestre». */
  bimestre: string;
  className?: string;
}

/** Nota con estado: aprobatoria en verde, desaprobatoria en rosa y sin nota «—» sin color. */
function FinalPill({ grade }: { grade: GradeCell }) {
  if (!grade.hasGrade) return <span className="text-[13px] text-muted">{grade.label}</span>;
  return (
    <span
      data-failing={grade.failing ? 'true' : undefined}
      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
        grade.failing ? 'bg-accent-soft text-accent' : 'bg-success text-success-ink'
      }`}
    >
      {grade.label}
    </span>
  );
}

export const CalificacionesTable: React.FC<CalificacionesTableProps> = ({
  rows,
  bimestre,
  className = ''
}) => {
  return (
    <div
      className={`bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-4 ${className}`}
    >
      {/* Card Header */}
      <div>
        <h3 className="text-base font-bold text-ink">
          Calificaciones por curso
        </h3>
        <p className="text-[11px] text-muted font-medium mt-0.5">
          Escala vigesimal - {bimestre}
        </p>
      </div>

      {/* Responsive Table Container */}
      <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
        <table className="w-full text-left border-collapse min-w-[540px]" aria-label="Notas por curso">
          <thead>
            <tr className="border-b border-line">
              <th className="py-2.5 px-3 text-[11px] font-semibold text-muted">
                Curso
              </th>
              <th className="py-2.5 px-3 text-[11px] font-semibold text-muted">
                Área
              </th>
              <th className="py-2.5 px-3 text-[11px] font-semibold text-muted">
                Criterios
              </th>
              <th className="py-2.5 px-3 text-[11px] font-semibold text-muted text-center">
                Final
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr
                key={row.key}
                className="align-top hover:bg-slate-50/60 transition-colors"
              >
                <td className="py-3 px-3">
                  <span className="text-[13px] font-bold text-ink block">
                    {row.courseName}
                  </span>
                </td>
                <td className="py-3 px-3 text-[12px] text-muted">
                  {row.areaName}
                </td>
                <td className="py-3 px-3">
                  {row.criteria.length === 0 && <span className="text-[12px] text-muted">Sin criterios</span>}
                  <ul className="space-y-1">
                    {row.criteria.map((criterion, j) => (
                      <li key={`${criterion.name}-${j}`} className="flex justify-between gap-3 text-[12px]">
                        <span className="text-muted">{criterion.name}</span>
                        <span
                          data-failing={criterion.grade.failing ? 'true' : undefined}
                          className={criterion.grade.failing ? 'font-bold text-accent' : 'text-ink'}
                        >
                          {criterion.grade.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="py-3 px-3 text-center">
                  <FinalPill grade={row.final} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
