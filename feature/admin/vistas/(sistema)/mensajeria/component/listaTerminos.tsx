'use client';

import { useId, useState } from 'react';
import { TERM_MAX } from '@/adapters/managementMessagingAdapter';
import type { TermRow } from '@/adapters/managementMessagingAdapter';
import { useDialog } from '@/hooks/useDialog';
import { useForbiddenTerms } from '@/hooks/useMessagingModeration';
import { CargandoLista, ErrorLista, ListaVacia } from './estadosBandeja';
import { actionButton, button, focus, input, primaryButton } from './estilosMensajeria';

/** Confirmación para eliminar un término: el borrado es físico y el término deja de filtrar al instante. */
function ConfirmarEliminar({ term, onConfirm, onClose }: { term: TermRow; onConfirm: () => Promise<string | null>; onClose: () => void }) {
  const { ref, onKeyDown } = useDialog(onClose);
  const titleId = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const failure = await onConfirm();
    setBusy(false);
    if (failure) setError(failure); else onClose();
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs">
      <div ref={ref} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-white p-5 shadow-xl">
        <h3 id={titleId} className="text-base font-bold text-ink">Eliminar término</h3>
        <p className="break-words text-xs text-ink">¿Eliminar «{term.term}» de la lista? Dejará de bloquear mensajes que lo contengan.</p>
        {error && <p role="alert" className="rounded-xl bg-accent-soft p-3 text-xs font-medium text-accent">{error}</p>}
        <div className="flex justify-end gap-2.5">
          <button type="button" data-autofocus onClick={onClose} disabled={busy} className={button}>Cancelar</button>
          <button type="button" onClick={confirm} disabled={busy} className={primaryButton}>{busy ? 'Eliminando...' : 'Eliminar'}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Lista de términos filtrados (`GET/POST/DELETE .../terms`). Sin `canRead` no pide nada; sin `canManage` no hay formulario ni «Eliminar».
 * El backend rechaza un término repetido (409) y uno sin letras ni números (400): el mensaje se muestra junto al campo.
 */
export function ListaTerminos({ canRead, canManage }: { canRead: boolean; canManage: boolean }) {
  const terms = useForbiddenTerms(canRead);
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TermRow | null>(null);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (adding) return;
    const trimmed = value.trim();
    if (!trimmed) { setError('Escribe el término.'); return; }
    setAdding(true);
    setError(null);
    const failure = await terms.add(trimmed);
    setAdding(false);
    if (failure) setError(failure); else setValue('');
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <form onSubmit={add} className="rounded-2xl border border-line bg-white p-4 shadow-xs">
          <label htmlFor={`${id}-termino`} className="mb-1.5 block text-xs font-bold text-ink">Nuevo término</label>
          <div className="flex flex-wrap items-start gap-2.5">
            <input id={`${id}-termino`} type="text" maxLength={TERM_MAX} value={value} disabled={adding} placeholder="Palabra o frase a bloquear"
              aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
              onChange={event => { setValue(event.target.value); if (error) setError(null); }} className={`${input} min-w-0 flex-1`} />
            <button type="submit" disabled={adding || !value.trim()} className={primaryButton}>{adding ? 'Agregando...' : 'Agregar'}</button>
          </div>
          <p className="mt-1 text-[11px] text-muted">{value.length}/{TERM_MAX} caracteres. Se ignoran mayúsculas, tildes y separadores.</p>
          {error && <p id={`${id}-error`} role="alert" className="mt-2 rounded-xl bg-accent-soft p-3 text-xs font-medium text-accent">{error}</p>}
        </form>
      )}

      {terms.loading && <CargandoLista label="Cargando términos" />}
      {!terms.loading && terms.error && <ErrorLista message={terms.error} forbidden={terms.forbidden} onRetry={terms.reload} />}
      {!terms.loading && !terms.error && terms.terms && terms.terms.length === 0 && <ListaVacia message="No hay términos filtrados." />}
      {!terms.loading && !terms.error && terms.terms && terms.terms.length > 0 && (
        <ul aria-label="Términos filtrados" className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white shadow-xs">
          {terms.terms.map(row => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
              <div className="min-w-0">
                <p className="break-words font-bold text-ink">{row.term}</p>
                <p className="text-[11px] text-muted">Agregado el {row.dateLabel}</p>
              </div>
              {canManage && (
                <button type="button" onClick={() => setRemoving(row)} aria-label={`Eliminar el término ${row.term}`} className={`${actionButton} ${focus}`}>Eliminar</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {removing && <ConfirmarEliminar term={removing} onConfirm={() => terms.remove(removing.id)} onClose={() => setRemoving(null)} />}
    </div>
  );
}
