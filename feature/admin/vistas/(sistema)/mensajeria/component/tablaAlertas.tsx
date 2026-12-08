'use client';

import { useState } from 'react';
import type { AlertRow } from '@/adapters/managementMessagingAdapter';
import { ModalMotivo } from '@/components/mensajeria/ModalMotivo';
import { useMessagingAlerts } from '@/hooks/useMessagingModeration';
import { CargandoLista, ErrorLista, FiltroEstado, InsigniaEstado, ListaVacia, Paginacion } from './estadosBandeja';
import { actionButton } from './estilosMensajeria';
import type { SupervisionTarget } from './modalLecturaSupervisada';

const COLUMNS = ['Fecha y hora', 'Tipo', 'Usuario', 'Alumno', 'Detalle', 'Estado', 'Acciones'] as const;
const EMPTY = { OPEN: 'No hay alertas abiertas.', RESOLVED: 'No hay alertas resueltas.', ALL: 'No hay alertas de mensajería.' } as const;

interface TablaAlertasProps {
  canRead: boolean;
  canResolve: boolean;
  canSupervise: boolean;
  onSupervise: (target: SupervisionTarget) => void;
}

/**
 * Bandeja de alertas de mensajería (`GET .../alerts`): intentos bloqueados por el filtro y mensajes reportados.
 * «Usuario» es quien intentó enviar (término bloqueado) o quien reportó (mensaje reportado). Toda alerta abierta se resuelve con
 * «Resolver alerta» (DECISION(#199): en un mensaje reportado cierra también el reporte); una huérfana muestra un aviso en lugar del botón.
 * Si la resolución falla con 409, el modal sigue abierto con el error mientras la lista se recarga detrás.
 * Sin conversación (bloqueo al crear una conversación) no se ofrece la lectura supervisada.
 */
export function TablaAlertas({ canRead, canResolve, canSupervise, onSupervise }: TablaAlertasProps) {
  const inbox = useMessagingAlerts(canRead);
  const [resolving, setResolving] = useState<AlertRow | null>(null);
  const { data, loading, error, forbidden, filter } = inbox;

  return (
    <div className="space-y-4">
      <FiltroEstado label="Estado de las alertas" value={filter} onChange={inbox.setFilter} />
      {loading && <CargandoLista label="Cargando alertas" />}
      {!loading && error && <ErrorLista message={error} forbidden={forbidden} onRetry={inbox.reload} />}
      {!loading && !error && data && data.rows.length === 0 && <ListaVacia message={EMPTY[filter]} />}
      {!loading && !error && data && data.rows.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-xs">
            <table className="w-full min-w-[1080px] text-left text-xs">
              <caption className="sr-only">Alertas de mensajería</caption>
              <thead className="border-b border-line bg-neutral/40 font-bold text-muted">
                <tr>{COLUMNS.map(label => <th key={label} scope="col" className={`p-3.5 ${label === 'Acciones' ? 'text-right' : ''}`}>{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map(row => (
                  <tr key={row.id} className="align-top transition hover:bg-neutral/20">
                    <td className="whitespace-nowrap p-3.5 text-muted">{row.dateLabel}</td>
                    <td className="whitespace-nowrap p-3.5 font-medium text-ink">{row.typeLabel}</td>
                    <td className="max-w-48 break-words p-3.5 text-ink">{row.userLabel}</td>
                    <td className="max-w-48 break-words p-3.5 text-ink">{row.studentLabel}</td>
                    <td className="max-w-md break-words p-3.5 text-ink">{row.detail}</td>
                    <td className="p-3.5">
                      <InsigniaEstado label={row.statusLabel} resolved={row.resolved} />
                      {row.resolutionLabel && <p className="mt-1.5 max-w-xs break-words text-[11px] text-muted">{row.resolutionLabel}</p>}
                    </td>
                    <td className="p-3.5">
                      <div className="flex min-w-48 flex-col items-end gap-2">
                        {canSupervise && row.canSupervise && row.conversationId !== null && (
                          <button type="button" onClick={() => onSupervise({ conversationId: row.conversationId!, messageId: row.messageId })} className={actionButton}
                            aria-label={`Leer conversación supervisada de la alerta del ${row.dateLabel}`}>
                            Leer conversación supervisada
                          </button>
                        )}
                        {canResolve && row.resolveAction && (
                          <button type="button" onClick={() => setResolving(row)} className={actionButton}
                            aria-label={`${row.resolveAction.label} de la alerta del ${row.dateLabel}`}>
                            {row.resolveAction.label}
                          </button>
                        )}
                        {row.unavailableNotice && <p className="max-w-48 text-right text-[11px] text-muted">{row.unavailableNotice}</p>}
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
      {resolving?.resolveAction && (
        <ModalMotivo
          title={resolving.resolveAction.label}
          description={resolving.closesReport ? 'Se cerrará la alerta y también su reporte, si sigue abierto.' : 'La alerta quedará cerrada con tu motivo.'}
          summary={`${resolving.typeLabel} · ${resolving.dateLabel} · ${resolving.detail}`}
          label="Motivo de la resolución" placeholder="Explica cómo se resolvió." submitLabel={resolving.resolveAction.label} submittingLabel="Resolviendo..."
          onSubmit={reason => inbox.resolve(resolving.resolveAction!, reason)} onClose={() => setResolving(null)} />
      )}
    </div>
  );
}
