'use client';

import React, { useId, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialog } from '@/hooks/useDialog';
import { REASON_MAX } from '@/adapters/messagingAdapter';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

interface FormularioMotivoProps {
  /** Etiqueta del campo, p. ej. «Motivo de la resolución». */
  label: string;
  placeholder?: string;
  submitLabel: string;
  submittingLabel: string;
  /** Error que viene de fuera (p. ej. del hook) y se muestra junto al propio de validación. */
  externalError?: string | null;
  /** Envía el motivo recortado: devuelve null si todo salió bien o el mensaje de error. */
  onSubmit: (reason: string) => Promise<string | null>;
  onCancel: () => void;
  /** Avisos que se muestran sobre el campo. */
  children?: ReactNode;
}

/**
 * Formulario de motivo obligatorio (1 a 500 caracteres tras recortar) con contador y error en línea.
 * El motivo vive solo en el estado de este componente: no se guarda en ningún otro sitio mientras el formulario está montado.
 */
export function FormularioMotivo({ label, placeholder, submitLabel, submittingLabel, externalError, onSubmit, onCancel, children }: FormularioMotivoProps) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const shown = error ?? externalError ?? null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = reason.trim();
    if (!trimmed) { setError('Indica el motivo.'); return; }
    setError(null);
    setSubmitting(true);
    const failure = await onSubmit(trimmed);
    setSubmitting(false);
    if (failure) setError(failure);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      <div>
        <label htmlFor={`${id}-motivo`} className="mb-1.5 block text-xs font-bold text-ink">
          {label} <span className="text-accent">*</span>
        </label>
        <textarea id={`${id}-motivo`} data-autofocus rows={4} maxLength={REASON_MAX} value={reason}
          aria-invalid={shown ? true : undefined} aria-describedby={shown ? `${id}-error` : undefined}
          onChange={event => { setReason(event.target.value); if (error) setError(null); }}
          placeholder={placeholder}
          className={`w-full resize-none rounded-xl border border-line bg-white p-3 text-xs text-ink placeholder:text-muted ${focus}`} />
        <p className="mt-1 text-right text-[11px] text-muted">{reason.length}/{REASON_MAX} caracteres</p>
      </div>
      {shown && <p id={`${id}-error`} role="alert" className="rounded-xl bg-accent-soft p-3 text-xs font-medium text-accent">{shown}</p>}
      <div className="flex items-center justify-end gap-2.5">
        <button type="button" onClick={onCancel} disabled={submitting}
          className={`min-h-10 rounded-xl border border-line bg-white px-4 py-2 text-xs font-bold text-muted hover:bg-neutral disabled:opacity-50 ${focus}`}>Cancelar</button>
        <button type="submit" disabled={submitting || !reason.trim()}
          className={`min-h-10 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`}>
          {submitting ? submittingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

interface ModalMotivoProps {
  title: string;
  description?: string;
  /** Contexto de lo que se resuelve (fecha y motivo de la fila), solo lectura. */
  summary?: string;
  label: string;
  placeholder?: string;
  submitLabel: string;
  submittingLabel: string;
  /** Envía el motivo: null si quedó hecho (el modal se cierra) o el mensaje de error. */
  onSubmit: (reason: string) => Promise<string | null>;
  onClose: () => void;
}

/**
 * Diálogo con un motivo obligatorio de hasta 500 caracteres (resolver un reporte o una alerta). Foco gestionado, Escape cierra.
 * Se monta solo mientras está abierto; al cerrarse el motivo se descarta.
 */
export function ModalMotivo({ title, description, summary, label, placeholder, submitLabel, submittingLabel, onSubmit, onClose }: ModalMotivoProps) {
  const { ref, onKeyDown } = useDialog(onClose);
  const titleId = useId();
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs">
      <div ref={ref} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line p-4 sm:p-5">
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-bold text-ink">{title}</h3>
            {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className={`shrink-0 rounded-lg p-1.5 text-muted hover:bg-neutral hover:text-ink ${focus}`}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="p-4 sm:p-5">
          <FormularioMotivo label={label} placeholder={placeholder} submitLabel={submitLabel} submittingLabel={submittingLabel} onCancel={onClose}
            onSubmit={async reason => { const failure = await onSubmit(reason); if (!failure) onClose(); return failure; }}>
            {summary && <p className="break-words rounded-xl border border-line bg-neutral p-3 text-xs text-ink">{summary}</p>}
          </FormularioMotivo>
        </div>
      </div>
    </div>
  );
}
