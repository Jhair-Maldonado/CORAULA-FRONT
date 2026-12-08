'use client';

import { useEffect, useId, useRef } from 'react';
import { Flag, ShieldCheck, X } from 'lucide-react';
import { REPORTED_MESSAGE_LABEL } from '@/adapters/managementMessagingAdapter';
import { initialsOf } from '@/adapters/messagingAdapter';
import { FormularioMotivo } from '@/components/mensajeria/ModalMotivo';
import { useDialog } from '@/hooks/useDialog';
import { useSupervisedConversation } from '@/hooks/useSupervisedConversation';
import { button, focus } from './estilosMensajeria';

/** Conversación a leer y, si viene de un reporte, el mensaje que se resalta. */
export interface SupervisionTarget {
  conversationId: number;
  messageId: number | null;
}

export const SUPERVISION_NOTICE = 'Esta lectura queda registrada en la auditoría con tu motivo. Cada página que consultes también se registra. La lectura se registra al enviarla, aunque cierres la ventana.';

/**
 * Lectura supervisada de una conversación (`POST .../conversations/{id}/supervise`) en un modal de solo lectura.
 * Paso 1: motivo obligatorio y aviso de auditoría; no se pide nada hasta enviarlo. Paso 2: participantes y mensajes, con el
 * mensaje reportado resaltado y «Cargar anteriores» (reenvía el mismo motivo; cada página queda auditada). Sin caja de envío.
 * Se monta solo mientras está abierto; al cerrarse el motivo y la conversación se descartan.
 */
export function ModalLecturaSupervisada({ target, onClose }: { target: SupervisionTarget; onClose: () => void }) {
  const supervision = useSupervisedConversation(target.conversationId, target.messageId);
  const { thread, loading } = supervision;
  // Mientras la lectura está en curso no se cierra: la auditoría ya se registra al enviarla.
  const { ref, onKeyDown } = useDialog(() => { if (!loading) onClose(); });
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const blocked = supervision.forbidden || supervision.notFound;
  const hasThread = thread !== null;

  // El foco se mantiene dentro del diálogo cuando el elemento enfocado desaparece o se deshabilita.
  useEffect(() => { if (loading) ref.current?.focus(); }, [loading, ref]);
  useEffect(() => { if (hasThread) titleRef.current?.focus(); }, [hasThread]);
  // Al agotarse las páginas el botón «Cargar anteriores» desaparece: si el foco estaba en él (o se perdió en body), pasa al título.
  const hadOlder = useRef(supervision.hasOlder);
  useEffect(() => {
    if (hadOlder.current && !supervision.hasOlder) {
      const active = document.activeElement;
      if (!active || active === document.body || active === ref.current) titleRef.current?.focus();
    }
    hadOlder.current = supervision.hasOlder;
  }, [supervision.hasOlder, ref]);
  useEffect(() => { if (blocked) closeRef.current?.focus(); }, [blocked]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs">
      <div ref={ref} tabIndex={-1} className="outline-none flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line p-4 sm:p-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="shrink-0 rounded-xl bg-accent-soft p-2 text-accent"><ShieldCheck size={18} aria-hidden="true" /></div>
            <div className="min-w-0">
              <h3 id={titleId} ref={titleRef} tabIndex={-1} className="text-base font-bold text-ink outline-none">{thread ? thread.header.title : 'Leer conversación supervisada'}</h3>
              <p className="mt-0.5 text-xs text-muted">
                {thread ? `Alumno: ${thread.header.studentName} · ${thread.header.kindLabel}` : 'Lectura de solo lectura para la Dirección.'}
              </p>
              {thread && <p className="mt-0.5 break-words text-xs text-muted">Participantes: {thread.header.participantsLabel}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={loading} aria-label="Cerrar" className={`shrink-0 rounded-lg p-1.5 text-muted hover:bg-neutral hover:text-ink ${focus}`}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {!thread && blocked && (
          <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
            <p role="alert" className="rounded-xl bg-accent-soft p-3 text-xs font-medium text-accent">{supervision.error}</p>
            <div className="flex justify-end"><button type="button" ref={closeRef} onClick={onClose} className={button}>Cerrar</button></div>
          </div>
        )}

        {!thread && !blocked && (
          <div className="overflow-y-auto p-4 sm:p-5">
            <FormularioMotivo label="Motivo de la lectura" placeholder="Explica por qué necesitas leer esta conversación." submitLabel="Leer conversación"
              submittingLabel="Abriendo..." externalError={supervision.error} onCancel={onClose}
              onSubmit={async reason => { await supervision.start(reason); return null; }}>
              <p role="note" className="rounded-xl border border-line bg-neutral p-3 text-xs font-medium text-ink">{SUPERVISION_NOTICE}</p>
            </FormularioMotivo>
          </div>
        )}

        {thread && (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto bg-neutral p-4 sm:p-5">
              {thread.highlightMissing && (
                <p role="status" className="rounded-xl border border-line bg-white p-3 text-xs font-medium text-ink">
                  El mensaje reportado no está entre los mensajes cargados.{supervision.hasOlder ? ' Carga mensajes anteriores para encontrarlo.' : ''}
                </p>
              )}
              {supervision.hasOlder && (
                <div className="space-y-1.5 text-center">
                  <button type="button" onClick={supervision.loadOlder} aria-disabled={supervision.loadingOlder || undefined}
                    className={`${button} ${supervision.loadingOlder ? 'cursor-not-allowed opacity-50' : ''}`}>
                    {supervision.loadingOlder ? 'Cargando...' : 'Cargar anteriores'}
                  </button>
                  <p className="text-[11px] text-muted">Cada página que cargues queda registrada en la auditoría con tu motivo.</p>
                </div>
              )}
              {supervision.notice && <p role="alert" className="rounded-xl bg-accent-soft p-3 text-xs font-medium text-accent">{supervision.notice}</p>}
              {thread.messages.length === 0 && <p role="status" className="text-center text-xs text-muted">La conversación todavía no tiene mensajes.</p>}
              <ol aria-label="Mensajes de la conversación" className="flex flex-col gap-3">
                {thread.messages.map(message => (
                  <li key={message.id}
                    className={`flex max-w-[85%] flex-col self-start rounded-2xl rounded-bl-none border p-3 shadow-xs ${message.highlighted ? 'border-accent bg-accent-soft' : 'border-line/60 bg-white'}`}>
                    {message.highlighted && (
                      <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-accent">
                        <Flag size={12} aria-hidden="true" />{REPORTED_MESSAGE_LABEL}
                      </span>
                    )}
                    <span className="mb-1 flex items-center gap-1.5 text-[10px] font-bold text-accent">
                      <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral text-[9px] text-ink">{initialsOf(message.senderName)}</span>
                      {message.senderName}{message.roleLabel ? ` · ${message.roleLabel}` : ''}
                    </span>
                    <p className="break-words text-xs font-medium leading-relaxed text-ink">{message.text}</p>
                    <span className="mt-1 self-end text-[9px] text-muted">{message.timeLabel}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-line p-3 sm:px-5">
              <p className="text-[11px] text-muted">Solo lectura: la Dirección no puede escribir en esta conversación.</p>
              <button type="button" onClick={onClose} data-autofocus className={button}>Cerrar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
