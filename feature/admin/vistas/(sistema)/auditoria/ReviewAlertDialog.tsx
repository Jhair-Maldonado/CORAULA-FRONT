'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Cancel01Icon } from 'hugeicons-react';
import { REVIEW_REASON_MAX } from '@/services/management/securityAlertsService';
import type { SecurityAlertReviewStateApi } from '@/types/securityAlertsApi';
import type { ReviewOutcome } from '@/hooks/useSecurityAlerts';
import { button, focus, input } from './estilosAuditoria';

interface ReviewAlertDialogProps {
  /** Resumen de la alerta que se revisa, ya traducido por el adapter. */
  summary: string;
  onSubmit: (state: SecurityAlertReviewStateApi, reason: string) => Promise<ReviewOutcome>;
  onClose: () => void;
}

const OPTIONS: ReadonlyArray<{ value: SecurityAlertReviewStateApi; label: string }> = [
  { value: 'REVIEWED', label: 'Marcar como revisada' },
  { value: 'DISMISSED', label: 'Descartar' },
];

/**
 * Diálogo modal para revisar una alerta abierta. La revisión es irreversible: exige elegir el resultado y escribir un motivo
 * (1 a 1000 caracteres). El envío tiene un guard síncrono contra el doble clic y el motivo nunca se interpreta como HTML.
 */
export function ReviewAlertDialog({ summary, onSubmit, onClose }: ReviewAlertDialogProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const [state, setState] = useState<SecurityAlertReviewStateApi>('REVIEWED');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setSubmitting(true);
    setMessage(null);
    try {
      const outcome = await onSubmit(state, reason);
      if (outcome.ok) onClose();
      else setMessage(outcome.message);
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  }

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-xs p-4">
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="review-alert-title" aria-busy={submitting}
      className="w-full max-w-lg min-w-0 max-h-[90vh] overflow-y-auto rounded-2xl border border-line border-t-4 border-t-accent bg-white p-5 sm:p-6 shadow-xl text-ink"
      onKeyDown={event => {
        if (event.key === 'Escape' && !sending.current) { event.stopPropagation(); onClose(); }
        if (event.key === 'Tab') {
          const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)');
          if (!nodes?.length) { event.preventDefault(); return; }
          const first = nodes[0], last = nodes[nodes.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
        }
      }}>
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3 mb-4">
        <h2 id="review-alert-title" className="text-base font-bold">Revisar alerta de seguridad</h2>
        <button type="button" onClick={onClose} disabled={submitting} aria-label="Cerrar revisión de alerta" className={`${button} shrink-0 px-3`}><Cancel01Icon size={18} aria-hidden="true" /></button>
      </div>
      <p className="text-xs text-muted mb-4">{summary}</p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2" disabled={submitting}>
          <legend className="text-xs font-bold text-muted mb-1">Resultado de la revisión</legend>
          {OPTIONS.map(option => <label key={option.value} className="flex items-center gap-2 text-xs font-semibold">
            <input type="radio" name="review-state" value={option.value} checked={state === option.value} onChange={() => setState(option.value)} className={`accent-accent ${focus}`} />
            {option.label}
          </label>)}
        </fieldset>
        <label className="text-xs font-bold text-muted flex flex-col gap-2">
          Motivo
          <textarea value={reason} maxLength={REVIEW_REASON_MAX} rows={4} required disabled={submitting} aria-describedby="review-alert-counter review-alert-warning"
            onChange={event => setReason(event.target.value)} className={`${input} font-normal resize-y`} />
          <span id="review-alert-counter" className="text-[11px] font-medium text-muted self-end">{reason.length}/{REVIEW_REASON_MAX}</span>
        </label>
        <p id="review-alert-warning" className="text-[11px] text-ink bg-accent-soft border border-line rounded-xl px-3 py-2">
          La revisión es irreversible: no podrás cambiar el resultado ni el motivo después de guardarla.
        </p>
        {message && <p role="alert" className="text-xs text-ink border border-line rounded-xl bg-white px-3 py-2">{message}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} disabled={submitting} className={button}>Cancelar</button>
          <button type="submit" disabled={submitting} className={`${button} bg-accent text-white hover:bg-accent/90`}>{submitting ? 'Guardando...' : 'Guardar revisión'}</button>
        </div>
      </form>
    </div>
  </div>;
}
