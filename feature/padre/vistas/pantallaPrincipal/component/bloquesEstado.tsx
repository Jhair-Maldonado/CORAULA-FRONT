'use client';

import React from 'react';
import { Alert01Icon, ArrowReloadHorizontalIcon } from 'hugeicons-react';

/** Marcador de carga de un bloque; el texto es solo para lectores de pantalla. */
export function BloqueCarga({ etiqueta, className = 'h-24' }: { etiqueta: string; className?: string }) {
  return <div role="status" aria-label={etiqueta} className={`w-full animate-pulse rounded-2xl bg-line ${className}`} />;
}

/** Error de un bloque, con «Reintentar» salvo que se indique lo contrario (403). */
export function BloqueError({ message, onRetry, compact = false }: { message: string; onRetry?: () => void; compact?: boolean }) {
  return (
    <div role="alert" className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-soft text-accent ${compact ? 'p-3 text-[10px]' : 'p-4 text-xs'}`}>
      <p className="flex items-center gap-2 font-semibold"><Alert01Icon size={compact ? 14 : 16} aria-hidden="true" className="shrink-0" /> {message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-accent/90">
          <ArrowReloadHorizontalIcon size={13} aria-hidden="true" /> Reintentar
        </button>
      )}
    </div>
  );
}

/** Bloque sin datos: icono, título y detalle opcional; `children` admite un enlace. */
export function BloqueVacio({ titulo, detalle, children }: { titulo: string; detalle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-neutral/60 p-6 text-center">
      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-muted shadow-sm">
        <Alert01Icon size={18} aria-hidden="true" />
      </div>
      <h4 className="text-[11px] font-black uppercase tracking-wider text-ink">{titulo}</h4>
      {detalle && <p className="mt-1 text-[10px] text-muted">{detalle}</p>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

/** Estilo común de los enlaces del panel. */
export const ENLACE_PANEL = 'inline-flex items-center gap-1 text-[11px] font-bold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent';
