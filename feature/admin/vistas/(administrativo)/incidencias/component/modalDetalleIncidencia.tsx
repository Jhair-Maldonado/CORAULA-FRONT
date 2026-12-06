'use client';

import { useEffect, useRef } from 'react';
import { Cancel01Icon } from 'hugeicons-react';
import { useIncidentDetail } from '@/hooks/useManagementIncidents';
import type { SectionLabel } from '@/types/adminTeacher';
import { button, focus, primaryButton } from './estilosIncidencias';

interface ModalDetalleIncidenciaProps {
  incidentId: number;
  sectionLabels: ReadonlyMap<number, SectionLabel>;
  onClose: () => void;
}

/**
 * Detalle de una incidencia (solo lectura). Foco gestionado: al abrir se enfoca el diálogo, Tab queda dentro,
 * Escape lo cierra y al cerrar el foco vuelve al elemento que lo abrió.
 */
export function ModalDetalleIncidencia({ incidentId, sectionLabels, onClose }: ModalDetalleIncidenciaProps) {
  const { loading, error, notFound, detail, reload } = useIncidentDetail(incidentId, sectionLabels);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); return; }
    if (event.key !== 'Tab') return;
    const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled)');
    if (!nodes?.length) { event.preventDefault(); return; }
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs">
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detalle-incidencia-title"
        aria-busy={loading}
        onKeyDown={onKeyDown}
        className={`flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-line border-t-4 border-t-accent bg-white shadow-xl text-ink ${focus}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line p-5">
          <h2 id="detalle-incidencia-title" className="text-base font-bold">Detalle de la incidencia</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar detalle" className={`${button} shrink-0 px-3`}><Cancel01Icon size={18} aria-hidden="true" /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading && <p role="status" className="py-8 text-center text-xs text-muted">Cargando incidencia...</p>}
          {!loading && error && (
            <div role="alert" className="rounded-xl border border-line bg-neutral/40 p-5 text-center text-xs">
              <p className="font-semibold">{error}</p>
              {!notFound && <button type="button" onClick={reload} className={`${primaryButton} mt-3`}>Reintentar</button>}
            </div>
          )}
          {!loading && !error && detail && (
            <>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-neutral/40 p-4 text-xs sm:grid-cols-3">
                <Dato titulo="Estudiante" valor={detail.studentName} nota={detail.studentCode} />
                <Dato titulo="Sección" valor={detail.sectionLabel} />
                <Dato titulo="Docente" valor={detail.teacherName} />
                <Dato titulo="Fecha y hora" valor={detail.dateLabel} />
                <Dato titulo="Lugar" valor={detail.location} />
                <div>
                  <p className="font-medium text-muted">Gravedad</p>
                  <span className={`mt-1 inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${detail.badgeClassName}`}>{detail.severityLabel}</span>
                </div>
              </div>
              <div className="rounded-xl border border-line p-4">
                <p className="mb-1 text-xs font-bold">Descripción</p>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{detail.description}</p>
              </div>
              <div className="rounded-xl border border-line p-4">
                <p className="mb-1 text-xs font-bold">Acciones tomadas</p>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{detail.actionsTaken}</p>
              </div>
              <p className="text-[11px] text-muted">Registrada el {detail.createdLabel}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Dato({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div>
      <p className="font-medium text-muted">{titulo}</p>
      <p className="mt-0.5 font-bold">{valor}</p>
      {nota && <p className="text-[10px] text-muted">{nota}</p>}
    </div>
  );
}
