'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Flag, X } from 'lucide-react';
import { useDialog } from '@/hooks/useDialog';
import { REASON_MAX } from '@/adapters/messagingAdapter';

/** Mensaje que se reporta, tal como lo pinta la vista. */
export interface ReportTarget {
  id: number;
  senderName: string;
  text: string;
  timeLabel: string;
}

interface ModalReportarMensajeProps {
  /** Mensaje a reportar; con null el modal está cerrado. */
  message: ReportTarget | null;
  onClose: () => void;
  /** Envía el reporte al backend: devuelve null si quedó registrado o el mensaje de error. */
  onSubmit: (messageId: number, reason: string) => Promise<string | null>;
}

/**
 * Reporte de un mensaje a la Dirección (`POST .../messages/{id}/reports`): motivo obligatorio de hasta 500 caracteres,
 * contador, confirmación al terminar, foco gestionado y Escape para cerrar. Solo se monta mientras `message` no es nulo.
 */
export function ModalReportarMensaje({ message, onClose, onSubmit }: ModalReportarMensajeProps) {
  if (!message) return null;
  return <ReportDialog key={message.id} message={message} onClose={onClose} onSubmit={onSubmit} />;
}

function ReportDialog({ message, onClose, onSubmit }: Omit<ModalReportarMensajeProps, 'message'> & { message: ReportTarget }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const { ref, onKeyDown } = useDialog(onClose);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Al confirmarse el reporte el formulario desaparece: el foco pasa a «Cerrar» para no perderse.
  useEffect(() => { if (done) closeRef.current?.focus?.(); }, [done]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || done) return;
    if (!reason.trim()) { setError('Indica el motivo del reporte.'); return; }
    setError(null);
    setSubmitting(true);
    const failure = await onSubmit(message.id, reason);
    setSubmitting(false);
    if (failure) setError(failure); else setDone(true);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="reportar-mensaje-titulo" onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs">
      <div ref={ref} className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto border border-line">
        <div className="p-4 sm:p-5 border-b border-line flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-accent-soft text-accent shrink-0"><Flag size={18} aria-hidden="true" /></div>
            <div className="min-w-0">
              <h3 id="reportar-mensaje-titulo" className="text-base font-bold text-ink">Reportar mensaje a la Dirección</h3>
              <p className="text-xs text-muted mt-0.5">La Dirección revisará el mensaje y su contexto.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 text-muted hover:text-ink hover:bg-neutral rounded-lg shrink-0">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <div role="status" className="p-3 bg-success text-success-ink rounded-xl text-xs font-bold flex items-center gap-2">
              <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
              <span>Reporte enviado a la Dirección.</span>
            </div>
            <div className="flex justify-end">
              <button ref={closeRef} type="button" onClick={onClose} data-autofocus
                className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90">Cerrar</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="p-4 sm:p-5 space-y-4">
            <div className="bg-neutral border border-line rounded-xl p-3">
              <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">{message.senderName} · {message.timeLabel}</p>
              <p className="text-xs text-ink break-words">&ldquo;{message.text}&rdquo;</p>
            </div>
            <div>
              <label htmlFor="reportar-mensaje-motivo" className="block text-xs font-bold text-ink mb-1.5">
                Motivo del reporte <span className="text-accent">*</span>
              </label>
              <textarea id="reportar-mensaje-motivo" data-autofocus rows={4} maxLength={REASON_MAX} value={reason}
                aria-invalid={error ? true : undefined} aria-describedby={error ? 'reportar-mensaje-error' : undefined}
                onChange={e => { setReason(e.target.value); if (error) setError(null); }}
                placeholder="Explica por qué reportas este mensaje."
                className="w-full p-3 rounded-xl border border-line bg-white text-xs text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent resize-none" />
              <p className="text-[11px] text-muted text-right mt-1">{reason.length}/{REASON_MAX} caracteres</p>
            </div>
            {error && <p id="reportar-mensaje-error" role="alert" className="p-3 bg-accent-soft text-accent rounded-xl text-xs font-medium">{error}</p>}
            <div className="flex items-center justify-end gap-2.5">
              <button type="button" onClick={onClose} disabled={submitting}
                className="px-4 py-2 rounded-xl border border-line bg-white hover:bg-neutral text-xs font-bold text-muted disabled:opacity-50">Cancelar</button>
              <button type="submit" disabled={submitting || !reason.trim()}
                className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90 disabled:opacity-50 disabled:cursor-not-allowed">
                {submitting ? 'Enviando...' : 'Enviar reporte'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
