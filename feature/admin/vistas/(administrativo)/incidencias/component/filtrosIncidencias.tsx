'use client';

import type { FormEvent } from 'react';
import { Search01Icon } from 'hugeicons-react';
import { SEVERITY_OPTIONS, type IncidentFilters } from '@/adapters/managementIncidentsAdapter';
import { button, input, primaryButton } from './estilosIncidencias';

interface FiltrosIncidenciasProps {
  filters: IncidentFilters;
  onChange: (next: IncidentFilters) => void;
  /** Error de validación de los filtros (rango de fechas), o null. */
  message: string | null;
  sectionOptions: ReadonlyArray<{ value: string; label: string }>;
  /** Aviso si las secciones no se pudieron cargar: el selector queda deshabilitado. */
  sectionsNotice: string | null;
  onApply: () => void;
  onClear: () => void;
}

/** Filtros de la bandeja: sección, gravedad y rango de fechas (YYYY-MM-DD, hora de Lima). */
export function FiltrosIncidencias({ filters, onChange, message, sectionOptions, sectionsNotice, onApply, onClear }: FiltrosIncidenciasProps) {
  const sectionsDisabled = !!sectionsNotice;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onApply();
  };
  return (
    <form onSubmit={submit} aria-label="Filtros de incidencias" className="rounded-2xl border border-line bg-white p-4 shadow-xs">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-2 text-xs font-bold text-muted">
          Sección
          <select
            value={filters.sectionId}
            disabled={sectionsDisabled}
            onChange={event => onChange({ ...filters, sectionId: event.target.value })}
            aria-describedby={sectionsNotice ? 'incidencias-secciones-aviso' : undefined}
            className={input}
          >
            <option value="">Todas</option>
            {sectionOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-xs font-bold text-muted">
          Gravedad
          <select value={filters.severity} onChange={event => onChange({ ...filters, severity: event.target.value as IncidentFilters['severity'] })} className={input}>
            <option value="">Todas</option>
            {SEVERITY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-xs font-bold text-muted">
          Desde
          <input type="date" value={filters.from} onChange={event => onChange({ ...filters, from: event.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-2 text-xs font-bold text-muted">
          Hasta
          <input
            type="date"
            value={filters.to}
            onChange={event => onChange({ ...filters, to: event.target.value })}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? 'incidencias-filtro-error' : undefined}
            className={input}
          />
        </label>
      </div>
      <p className="mt-3 text-[11px] text-muted">Las fechas incluyen el día completo, en hora de Lima.</p>
      {sectionsNotice && <p id="incidencias-secciones-aviso" role="status" className="mt-2 text-xs text-muted">{sectionsNotice}</p>}
      {message && <p id="incidencias-filtro-error" role="alert" className="mt-2 text-xs font-semibold text-accent">{message}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" className={`${primaryButton} inline-flex items-center gap-2`}><Search01Icon size={16} aria-hidden="true" />Aplicar</button>
        <button type="button" onClick={onClear} className={button}>Limpiar</button>
      </div>
    </form>
  );
}
