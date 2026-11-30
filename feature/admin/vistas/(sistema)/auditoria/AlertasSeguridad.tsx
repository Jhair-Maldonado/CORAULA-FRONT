'use client';

import { useState, type FormEvent } from 'react';
import { Clock01Icon, Search01Icon } from 'hugeicons-react';
import { useCan } from '@/hooks/useCan';
import { useSecurityAlerts } from '@/hooks/useSecurityAlerts';
import { ALERT_STATE_OPTIONS, ALERT_TYPE_OPTIONS, type SecurityAlertView } from '@/adapters/securityAlertsAdapter';
import { button, ErrorNotice, input } from './estilosAuditoria';
import { ReviewAlertDialog } from './ReviewAlertDialog';

const COLUMNS = ['Fecha', 'Usuario', 'Tipo', 'Evidencia', 'Estado', 'Acción'] as const;

/**
 * Pestaña «Alertas de seguridad» de Auditoría (FRONT #186). Lista paginada con filtros y revisión de alertas abiertas.
 * Sin permiso de lectura no consulta nada; el botón «Revisar» exige además `securityAlert.review`.
 */
export function AlertasSeguridad() {
  const canRead = useCan('securityAlert.read');
  const canReview = useCan('securityAlert.review');
  const alerts = useSecurityAlerts(canRead, canReview);
  const [reviewing, setReviewing] = useState<SecurityAlertView | null>(null);
  const { filters, setFilters } = alerts;

  if (!canRead) {
    return <div role="alert" className="p-4 border border-line rounded-xl bg-white text-ink text-xs">No tienes permiso para consultar alertas de seguridad.</div>;
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    alerts.apply();
  }

  const { data } = alerts;

  return <div className="flex flex-col gap-6">
    <form onSubmit={applyFilters} className="bg-white border border-line rounded-2xl p-4 shadow-sm" aria-label="Filtros de alertas de seguridad">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <label className="text-xs font-bold text-muted flex flex-col gap-2">Estado
          <select value={filters.state} onChange={event => setFilters({ ...filters, state: event.target.value })} className={input}>
            <option value="">Todos</option>
            {ALERT_STATE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-muted flex flex-col gap-2">Tipo
          <select value={filters.type} onChange={event => setFilters({ ...filters, type: event.target.value })} className={input}>
            <option value="">Todos</option>
            {ALERT_TYPE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-muted flex flex-col gap-2">Usuario ID
          <input type="number" min={1} step={1} value={filters.userId} onChange={event => setFilters({ ...filters, userId: event.target.value })} className={input} />
        </label>
        <label className="text-xs font-bold text-muted flex flex-col gap-2">Fecha desde
          <input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} className={input} />
        </label>
        <label className="text-xs font-bold text-muted flex flex-col gap-2">Fecha hasta
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={event => setFilters({ ...filters, to: event.target.value })} className={input} />
        </label>
      </div>
      <p className="text-[11px] text-muted mt-3">Las fechas incluyen el día completo según tu hora local.</p>
      {alerts.filterMessage && <p role="alert" className="text-xs text-ink mt-2">{alerts.filterMessage}</p>}
      <div className="flex flex-wrap gap-2 mt-4">
        <button type="submit" className={`${button} bg-accent text-white hover:bg-accent/90 flex items-center gap-2`}><Search01Icon size={16} aria-hidden="true" />Filtrar</button>
        <button type="button" className={button} onClick={alerts.clear}>Limpiar</button>
      </div>
    </form>

    {alerts.loading && <p role="status" className="flex items-center gap-2 p-4 bg-white rounded-xl border border-line text-xs text-muted"><Clock01Icon size={18} aria-hidden="true" className="text-accent" />Cargando alertas de seguridad...</p>}
    {alerts.error && (alerts.forbidden
      ? <div role="alert" className="p-4 border border-line rounded-xl bg-white text-ink text-xs">{alerts.error}</div>
      : <ErrorNotice message={alerts.error} retry={alerts.reload} />)}
    {data && <>
      {data.items.length === 0
        ? <div role="status" className="p-8 text-center bg-white border border-dashed border-line rounded-xl"><p className="text-sm font-bold">No hay alertas para los filtros seleccionados.</p><p className="text-xs text-muted mt-2">Ajusta los filtros o límpialos para consultar nuevamente.</p></div>
        : <div className="min-w-0 overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
          <table className="w-full min-w-[900px] text-xs text-left">
            <caption className="sr-only">Alertas de seguridad</caption>
            <thead className="bg-neutral/40 text-muted"><tr>{COLUMNS.map(label => <th key={label} scope="col" className="px-4 py-3 font-bold">{label}</th>)}</tr></thead>
            <tbody>{data.items.map(alert => <tr key={alert.id} className="border-t border-line hover:bg-canvas/50 align-top">
              <td className="px-4 py-3 whitespace-nowrap">{alert.createdAtIso ? <time dateTime={alert.createdAtIso}>{alert.createdAtLabel}</time> : alert.createdAtLabel}</td>
              <td className="px-4 py-3 whitespace-nowrap">{alert.userLabel}</td>
              <td className="px-4 py-3 break-words max-w-48 font-semibold">{alert.typeLabel}</td>
              <td className="px-4 py-3 break-words min-w-40 max-w-64 text-muted">{alert.evidenceLabel}</td>
              <td className="px-4 py-3"><span className="inline-block border border-line rounded-lg bg-neutral/40 px-2 py-1 font-semibold">{alert.stateLabel}</span></td>
              <td className="px-4 py-3 break-words min-w-48 max-w-72">
                {alert.isOpen
                  ? canReview && <button type="button" aria-label={`Revisar alerta de ${alert.userLabel}: ${alert.typeLabel}`} onClick={() => setReviewing(alert)} className={`${button} text-accent whitespace-nowrap`}>Revisar</button>
                  : <div className="flex flex-col gap-1">
                    {alert.reviewedByLabel && <span className="font-semibold">{alert.reviewedByLabel}</span>}
                    {alert.reviewedAtLabel && <span className="text-muted">{alert.reviewedAtLabel}</span>}
                    {alert.reviewReason && <span className="text-muted whitespace-pre-wrap">{alert.reviewReason}</span>}
                  </div>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span>{data.totalElements} alertas · Página {data.totalPages ? data.page + 1 : 0} de {data.totalPages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={data.page <= 0 || data.totalPages === 0} onClick={() => alerts.goToPage(data.page - 1)} className={`${button} bg-white`}>Anterior</button>
          <button type="button" disabled={data.page + 1 >= data.totalPages} onClick={() => alerts.goToPage(data.page + 1)} className={`${button} bg-white`}>Siguiente</button>
        </div>
      </div>
    </>}
    {reviewing && <ReviewAlertDialog key={reviewing.id} summary={`${reviewing.userLabel} · ${reviewing.typeLabel}`}
      onSubmit={(state, reason) => alerts.review(reviewing.id, state, reason)} onClose={() => setReviewing(null)} />}
  </div>;
}
