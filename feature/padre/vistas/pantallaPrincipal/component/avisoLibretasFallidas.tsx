'use client';

import React from 'react';
import { failedEntries, type ReportEntry } from '@/adapters/guardianHomeAdapter';
import { BloqueError } from './bloquesEstado';

/**
 * Aviso por cada libreta que no cargó («No se pudo cargar la libreta del Bimestre N.»), con «Reintentar» solo para
 * esa libreta. Las demás siguen mostrándose. Con 403 no hay reintento. Una libreta que se está reintentando muestra
 * «Reintentando…» y no repite la petición.
 */
export function AvisoLibretasFallidas({ entries, onRetry }: { entries: readonly ReportEntry[]; onRetry: (bimesterId: number) => void }) {
  const pending = failedEntries(entries);
  if (pending.length === 0) return null;
  return (
    <div className="space-y-2">
      {pending.map(entry => entry.status === 'loading'
        ? <p key={entry.bimester.bimesterId} role="status" className="text-[10px] font-semibold text-muted">Reintentando la libreta del Bimestre {entry.bimester.number}…</p>
        : <BloqueError key={entry.bimester.bimesterId} compact message={entry.message} onRetry={entry.retryable ? () => onRetry(entry.bimester.bimesterId) : undefined} />)}
    </div>
  );
}
