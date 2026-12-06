'use client';

import { useState } from 'react';
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon } from 'hugeicons-react';
import { useCan } from '@/hooks/useCan';
import { useManagementIncidents } from '@/hooks/useManagementIncidents';
import { FiltrosIncidencias } from './component/filtrosIncidencias';
import { ModalDetalleIncidencia } from './component/modalDetalleIncidencia';
import { button, primaryButton } from './component/estilosIncidencias';

const COLUMNS = ['Fecha y hora', 'Estudiante', 'Sección', 'Docente', 'Gravedad', 'Lugar', 'Acción'] as const;

/**
 * Bandeja de incidencias de la Dirección (FRONT #209, solo ADMINISTRADOR). Lista paginada con filtros y detalle.
 * La vista solo usa el hook; sin permiso `incident.read` no se hace ninguna petición.
 */
export default function VistaBandejaIncidencias() {
  const canRead = useCan('incident.read');
  const incidents = useManagementIncidents(canRead);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  if (!canRead) {
    return (
      <div className="p-6">
        <p role="alert" className="rounded-xl border border-line bg-white p-4 text-sm font-semibold text-ink">No tienes acceso a la bandeja de incidencias.</p>
      </div>
    );
  }

  const { data, loading, error, forbidden } = incidents;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-ink">
          <Alert02Icon className="text-accent" size={24} aria-hidden="true" />
          Incidencias
        </h1>
        <p className="mt-0.5 text-xs text-muted">Consulta las incidencias disciplinarias registradas por los docentes (solo lectura).</p>
      </div>

      <FiltrosIncidencias
        filters={incidents.filters}
        onChange={incidents.setFilters}
        message={incidents.filterMessage}
        sectionOptions={incidents.sectionOptions}
        sectionsNotice={incidents.sectionsNotice}
        onApply={incidents.apply}
        onClear={incidents.clear}
      />

      {loading && (
        <div role="status" aria-label="Cargando incidencias" className="space-y-3">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-14 animate-pulse rounded-xl border border-line bg-white" />)}
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-ink">
          <Alert02Icon size={24} className="mx-auto mb-2 text-accent" aria-hidden="true" />
          <p className="font-semibold">{error}</p>
          {!forbidden && <button type="button" onClick={incidents.reload} className={`${primaryButton} mt-3`}>Reintentar</button>}
        </div>
      )}

      {!loading && !error && data && data.rows.length === 0 && (
        <div role="status" className="rounded-2xl border border-dashed border-line bg-white p-12 text-center text-sm">
          <p className="font-semibold text-ink">
            {incidents.filtered ? 'No hay incidencias que coincidan con los filtros.' : 'No hay incidencias registradas.'}
          </p>
        </div>
      )}

      {!loading && !error && data && data.rows.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-xs">
            <table className="w-full min-w-[900px] text-left text-xs">
              <caption className="sr-only">Incidencias</caption>
              <thead className="border-b border-line bg-neutral/40 font-bold text-muted">
                <tr>{COLUMNS.map(label => <th key={label} scope="col" className="p-3.5">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map(row => (
                  <tr key={row.id} className="transition hover:bg-neutral/20">
                    <td className="whitespace-nowrap p-3.5 text-muted">{row.dateLabel}</td>
                    <td className="p-3.5 font-medium text-ink">
                      {row.studentName}
                      <span className="ml-1.5 text-[10px] font-normal text-muted">{row.studentCode}</span>
                    </td>
                    <td className="p-3.5 text-ink">{row.sectionLabel}</td>
                    <td className="p-3.5 text-ink">{row.teacherName}</td>
                    <td className="p-3.5">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${row.badgeClassName}`}>{row.severityLabel}</span>
                    </td>
                    <td className="p-3.5 text-muted">{row.location}</td>
                    <td className="p-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedId(row.id)}
                        aria-label={`Ver detalle de la incidencia de ${row.studentName}`}
                        className="rounded-xl border border-accent bg-accent/5 px-3 py-1.5 text-xs font-bold text-accent transition hover:bg-accent hover:text-white"
                      >
                        Ver detalle
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <button type="button" onClick={() => incidents.goToPage(data.page - 1)} disabled={data.page <= 0} className={`${button} inline-flex items-center gap-1`}>
              <ArrowLeft01Icon size={14} aria-hidden="true" /> Anterior
            </button>
            <span className="text-xs text-muted">
              Página {data.page + 1} de {data.totalPages} (Total: {data.totalElements})
            </span>
            <button type="button" onClick={() => incidents.goToPage(data.page + 1)} disabled={data.page + 1 >= data.totalPages} className={`${button} inline-flex items-center gap-1`}>
              Siguiente <ArrowRight01Icon size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {selectedId !== null && (
        <ModalDetalleIncidencia incidentId={selectedId} sectionLabels={incidents.sectionLabels} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}
