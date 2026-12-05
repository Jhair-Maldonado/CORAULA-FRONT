import React from 'react';
import type { AreaRow } from '@/adapters/studentReportAdapter';

interface LibretaResumenCardProps {
  periodo: string;
  bimestre: string;
  /** «Publicada el 09/10/2026». */
  publicada: string;
  areas: AreaRow[];
  downloading: boolean;
  downloadError: string | null;
  onDownload: () => void;
  className?: string;
}


/** Tarjeta lateral de la libreta: periodo, bimestre, fecha de publicación, resumen por área y descarga del PDF. */
export const LibretaResumenCard: React.FC<LibretaResumenCardProps> = ({
  periodo, bimestre, publicada, areas, downloading, downloadError, onDownload, className = ''
}) => {
  return (
    <div
      className={`bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-3.5 ${className}`}
    >
      <div>
        <span className="text-[13px] font-semibold text-muted block">
          {periodo}
        </span>
        <div className="text-[24px] font-black text-accent tracking-tight leading-tight my-1">
          {bimestre}
        </div>
        <span className="text-[12px] font-bold text-success-ink inline-block">
          {publicada}
        </span>
      </div>

      <div className="h-px bg-line w-full my-1" />

      <div>
        <h4 className="text-[13px] font-bold text-ink mb-3">
          Resumen por área
        </h4>
        {areas.length === 0 && <p className="text-[12px] text-muted">Sin áreas registradas</p>}
        <ul className="divide-y divide-line text-[12px]">
          {areas.map((area) => (
            <li key={area.key} className="flex justify-between gap-3 py-2">
              <span className="text-ink">{area.name}</span>
              <span
                data-failing={area.grade.failing ? 'true' : undefined}
                className={area.grade.failing ? 'font-bold text-accent' : 'font-bold text-ink'}
              >
                {area.grade.label}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={downloading}
          onClick={onDownload}
          className="rounded-lg bg-accent px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50"
        >
          {downloading ? 'Descargando…' : 'Descargar PDF'}
        </button>
        {downloadError && <p role="alert" className="text-[12px] text-accent">{downloadError}</p>}
      </div>
    </div>
  );
};
