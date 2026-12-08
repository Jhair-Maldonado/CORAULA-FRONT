'use client';

import React from 'react';
import Link from 'next/link';
import { buildGradeTable } from '@/adapters/guardianHomeAdapter';
import type { PublishedReportsState } from '@/hooks/useGuardianPublishedReports';
import { formatReportGrade, isFailingGrade } from '@/services/padres/guardianReportService';
import { AvisoLibretasFallidas } from './avisoLibretasFallidas';
import { BloqueCarga, BloqueError, BloqueVacio, ENLACE_PANEL } from './bloquesEstado';

/**
 * Notas por curso, con una columna por bimestre publicado cuya libreta cargó. «—» donde el curso no tiene nota.
 * Los mismos datos del gráfico del Resumen: no se vuelve a consultar al cambiar de pestaña.
 */
export function TabCalificaciones({ reports }: { reports: PublishedReportsState }) {
  if (reports.status === 'loading') return <BloqueCarga etiqueta="Cargando calificaciones" className="h-64" />;
  if (reports.status === 'error') return <BloqueError message={reports.error ?? ''} onRetry={reports.retryable ? reports.reload : undefined} />;
  if (reports.published.length === 0) {
    return (
      <BloqueVacio titulo="Aún no hay libretas publicadas" detalle="Cuando el colegio publique una libreta, verás aquí las notas por curso.">
        <Link href="/padre/libreta" className={ENLACE_PANEL}>Ir a la libreta</Link>
      </BloqueVacio>
    );
  }
  const table = buildGradeTable(reports.entries);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[11px] font-black uppercase tracking-wider text-ink">Notas por curso</h3>
        <Link href="/padre/libreta" className={ENLACE_PANEL}>Ver libreta completa</Link>
      </div>
      <AvisoLibretasFallidas entries={reports.entries} onRetry={reports.retryReport} />
      {table.columns.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line bg-neutral shadow-sm">
          <table className="w-full min-w-[480px] text-left" aria-label="Notas por curso y bimestre">
            <thead>
              <tr className="border-b border-line bg-white">
                <th scope="col" className="p-2 text-[9px] font-bold uppercase tracking-wider text-muted">Área</th>
                <th scope="col" className="p-2 text-[9px] font-bold uppercase tracking-wider text-muted">Curso</th>
                {table.columns.map(column => (
                  <th key={column.key} scope="col" className="p-2 text-center text-[9px] font-bold uppercase tracking-wider text-muted">{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-white text-[10px] font-medium text-ink">
              {table.rows.map(row => (
                <tr key={row.key}>
                  <td className="p-2 text-muted">{row.areaName || '—'}</td>
                  <td className="p-2 font-semibold">{row.courseName || '—'}</td>
                  {row.cells.map((grade, index) => (
                    <td key={table.columns[index].key} className="p-2 text-center">
                      <span data-failing={isFailingGrade(grade) ? 'true' : undefined} className={isFailingGrade(grade) ? 'font-bold text-accent' : 'text-ink'}>
                        {formatReportGrade(grade)}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
