'use client';

import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon } from 'hugeicons-react';
import { MODERATION_FILTERS, type ModerationFilter } from '@/adapters/managementMessagingAdapter';
import { button, focus, primaryButton } from './estilosMensajeria';

/** Filtro de estado «Abiertos / Resueltos / Todos» (D5); «Abiertos» es el predeterminado del hook. */
export function FiltroEstado({ value, onChange, label }: { value: ModerationFilter; onChange: (next: ModerationFilter) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {MODERATION_FILTERS.map(option => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
          className={`min-h-10 rounded-xl border px-4 py-2 text-xs font-bold ${focus} ${value === option.value ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink hover:bg-neutral'}`}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CargandoLista({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {[1, 2, 3].map(i => <div key={i} className="h-14 animate-pulse rounded-xl border border-line bg-white" />)}
    </div>
  );
}

/** Error de carga con «Reintentar»; con 403 solo el aviso, sin reintento. */
export function ErrorLista({ message, forbidden, onRetry }: { message: string; forbidden: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-ink">
      <Alert02Icon size={24} className="mx-auto mb-2 text-accent" aria-hidden="true" />
      <p className="font-semibold">{message}</p>
      {!forbidden && <button type="button" onClick={onRetry} className={`${primaryButton} mt-3`}>Reintentar</button>}
    </div>
  );
}

export function ListaVacia({ message }: { message: string }) {
  return (
    <div role="status" className="rounded-2xl border border-dashed border-line bg-white p-12 text-center text-sm">
      <p className="font-semibold text-ink">{message}</p>
    </div>
  );
}

export function Paginacion({ page, totalPages, totalElements, onPage }: { page: number; totalPages: number; totalElements: number; onPage: (page: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
      <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 0} className={`${button} inline-flex items-center gap-1`}>
        <ArrowLeft01Icon size={14} aria-hidden="true" /> Anterior
      </button>
      <span className="text-xs text-muted">Página {page + 1} de {Math.max(totalPages, 1)} (Total: {totalElements})</span>
      <button type="button" onClick={() => onPage(page + 1)} disabled={page + 1 >= totalPages} className={`${button} inline-flex items-center gap-1`}>
        Siguiente <ArrowRight01Icon size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Insignia de estado: «Abierto» destacado y «Resuelto» en verde (texto además de color). */
export function InsigniaEstado({ label, resolved }: { label: string; resolved: boolean }) {
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${resolved ? 'border-success-ink/30 bg-success text-success-ink' : 'border-accent/30 bg-accent-soft text-accent'}`}>{label}</span>
  );
}
