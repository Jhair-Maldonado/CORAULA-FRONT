'use client';

import { useState } from 'react';
import type { ReportRow } from '@/adapters/managementMessagingAdapter';
import type { ResolveAction } from '@/adapters/managementMessagingAdapter';
import { ModalMotivo } from '@/components/mensajeria/ModalMotivo';
import { useMessagingReports } from '@/hooks/useMessagingModeration';
import { CargandoLista, ErrorLista, FiltroEstado, InsigniaEstado, ListaVacia, Paginacion } from './estadosBandeja';
import { actionButton } from './estilosMensajeria';
import type { SupervisionTarget } from './modalLecturaSupervisada';

const COLUMNS = ['Fecha y hora', 'Reportado por', 'Alumno', 'Motivo del reporte', 'Estado', 'Acciones'] as const;
const EMPTY = { OPEN: 'No hay reportes abiertos.', RESOLVED: 'No hay reportes resueltos.', ALL: 'No hay reportes de mensajes.' } as const;

interface TablaReportesProps {
  /** `messagingModeration.read`: sin él no se pide nada. */
  canRead: boolean;
  /** `messagingModeration.resolve`. */
  canResolve: boolean;
  /** `conversation.supervise`. */
  canSupervise: boolean;
  onSupervise: (target: SupervisionTarget) => void;
}

/** Bandeja de reportes de mensajes: filtro de estado, lectura supervisada y resolución con motivo (`GET .../reports`). */
export function TablaReportes({ canRead, canResolve, canSupervise, onSupervise }: TablaReportesProps) {
  const inbox = useMessagingReports(canRead);
  const [resolving, setResolving] = useState<{ row: ReportRow; action: ResolveAction } | null>(null);
  const { data, loading, error, forbidden, filter } = inbox;

  return (
    <div className="space-y-4">
      <FiltroEstado label="Estado de los reportes" value={filter} onChange={inbox.setFilter} />
      {loading && <CargandoLista label="Cargando reportes" />}
      {!loading && error && <ErrorLista message={error} forbidden={forbidden} onRetry={inbox.reload} />}
      {!loading && !error && data && data.rows.length === 0 && <ListaVacia message={EMPTY[filter]} />}
      {!loading && !error && data && data.rows.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-xs">
            <table className="w-full min-w-[980px] text-left text-xs">
              <caption className="sr-only">Reportes de mensajes</caption>
              <thead className="border-b border-line bg-neutral/40 font-bold text-muted">
                <tr>{COLUMNS.map(label => <th key={label} scope="col" className={`p-3.5 ${label === 'Acciones' ? 'text-right' : ''}`}>{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map(row => (
                  <tr key={row.id} className="align-top transition hover:bg-neutral/20">
                    <td className="whitespace-nowrap p-3.5 text-muted">{row.dateLabel}</td>
                    <td className="max-w-48 break-words p-3.5 text-ink">{row.reporterLabel}</td>
                    <td className="max-w-48 break-words p-3.5 text-ink">{row.studentLabel}</td>
                    <td className="max-w-md break-words p-3.5 text-ink">{row.reason}</td>
                    <td className="p-3.5">
                      <InsigniaEstado label={row.statusLabel} resolved={row.resolved} />
                      {row.resolutionLabel && <p className="mt-1.5 max-w-xs break-words text-[11px] text-muted">{row.resolutionLabel}</p>}
                    </td>
                    <td className="p-3.5">
                      <div className="flex flex-wrap justify-end gap-2">
                        {canSupervise && (
                          <button type="button" onClick={() => onSupervise({ conversationId: row.conversationId, messageId: row.messageId })} className={actionButton}
                            aria-label={`Leer conversación supervisada del reporte del ${row.dateLabel}`}>
                            Leer conversación supervisada
                          </button>
                        )}
                        {canResolve && row.resolveAction && (
                          <button type="button" onClick={() => setResolving({ row, action: row.resolveAction! })} className={actionButton}
                            aria-label={`${row.resolveAction.label} del ${row.dateLabel}`}>
                            {row.resolveAction.label}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Paginacion page={data.page} totalPages={data.totalPages} totalElements={data.totalElements} onPage={inbox.goToPage} />
        </div>
      )}
      {resolving && (
        <ModalMotivo
          title="Resolver reporte" description="Se cerrará el reporte y las alertas vinculadas." summary={`${resolving.row.dateLabel} · ${resolving.row.reason}`}
          label="Motivo de la resolución" placeholder="Explica cómo se resolvió el reporte." submitLabel="Resolver reporte" submittingLabel="Resolviendo..."
          onSubmit={reason => inbox.resolve(resolving.action, reason)} onClose={() => setResolving(null)} />
      )}
    </div>
  );
}
