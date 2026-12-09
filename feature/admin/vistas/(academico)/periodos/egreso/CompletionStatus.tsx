'use client';

import type { CompletionBatch, CompletionItemStatus, CompletionSingle } from '@/hooks/useEnrollmentCompletion';
import { Failure, secondaryButtonClass } from '../../secciones/sectionUi';

const itemText: Record<CompletionItemStatus, string> = {
  pending: 'Pendiente',
  running: 'En curso',
  done: 'Finalizada',
  failed: 'No se pudo finalizar',
  notAttempted: 'No intentada: el proceso se detuvo',
};

/**
 * Avance y resultado de la finalización de matrículas (FRONT #202). El avance se anuncia con `aria-live`;
 * el resultado por alumno distingue finalizadas, la que falló (con su motivo) y las no intentadas por la detención.
 */
export default function CompletionStatus({ single, batch, busy, onDismiss }: {
  single: CompletionSingle | null; batch: CompletionBatch | null; busy: boolean; onDismiss: () => void;
}) {
  if (!single && !batch) return null;
  return <section aria-label="Finalización de matrículas" className="bg-white rounded-2xl border border-line shadow-sm p-4 flex flex-col gap-3 text-xs">
    {single?.status === 'running' && <p role="status" aria-live="polite" className="text-muted">Finalizando la matrícula de {single.name}...</p>}
    {single?.status === 'done' && <p role="status" aria-live="polite" className="text-emerald-700">Matrícula de {single.name} finalizada. Se actualizó la vista previa.</p>}
    {single?.status === 'failed' && <Failure message={`${single.name}: ${single.message ?? ''}`} />}
    {batch && <>
      <p role="status" aria-live="polite" className={batch.finished ? 'font-bold text-ink' : 'text-muted'}>
        {batch.finished ? 'Finalización de matrículas terminada.' : `Finalizando ${batch.current} de ${batch.total}...`}
      </p>
      <ul className="flex flex-col gap-1">
        {batch.items.map(item => <li key={item.enrollmentId} className="flex flex-wrap gap-x-2">
          <span className="font-bold text-ink break-words">{item.name}:</span>
          <span className={item.status === 'failed' ? 'text-rose-700' : item.status === 'done' ? 'text-emerald-700' : 'text-muted'}>
            {itemText[item.status]}{item.message ? `. ${item.message}` : ''}
          </span>
        </li>)}
      </ul>
    </>}
    {!busy && <div><button type="button" onClick={onDismiss} className={secondaryButtonClass}>Cerrar aviso</button></div>}
  </section>;
}
