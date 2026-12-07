'use client';

import React, { useState } from 'react';
import { MessageSquarePlus, X } from 'lucide-react';
import { AvisoHorarioMensajeria } from '@/components/mensajeria/AvisoHorarioMensajeria';
import { useConversationTargets } from '@/hooks/useConversationTargets';
import { useCreateConversation } from '@/hooks/useCreateConversation';
import { useDialog } from '@/hooks/useDialog';
import { useSendingHours } from '@/hooks/useSendingHours';
import { CONTENT_MAX, SUBJECT_MAX } from '@/adapters/messagingAdapter';
import type { ConversationSummaryResponse } from '@/types/messagingApi';

interface ModalNuevaConversacionProps {
  open: boolean;
  /** GUARDIAN: el apoderado elige hijo y docente. TEACHER: el docente elige curso y alumno y escribe al apoderado. */
  mode: 'GUARDIAN' | 'TEACHER';
  onClose: () => void;
  /** Se invoca con la conversación creada por el backend. */
  onCreated: (conversation: ConversationSummaryResponse) => void;
}

/**
 * Formulario «Nueva conversación» (`POST /v1/me/conversations`): asunto opcional, «Incluir al alumno» (marcado por defecto) y
 * mensaje inicial obligatorio. Fuera del horario de envío el botón queda deshabilitado con el aviso. Solo se monta con `open`.
 */
export function ModalNuevaConversacion(props: ModalNuevaConversacionProps) {
  if (!props.open) return null;
  return <NewConversationDialog {...props} />;
}

const FIELD = 'w-full mt-1.5 p-2.5 rounded-lg border border-line bg-white text-ink text-xs font-semibold focus-visible:outline-accent';

function NewConversationDialog({ mode, onClose, onCreated }: ModalNuevaConversacionProps) {
  const guardian = mode === 'GUARDIAN';
  const [primaryValue, setPrimaryValue] = useState('');
  const [secondaryValue, setSecondaryValue] = useState('');
  const [subject, setSubject] = useState('');
  const [includeStudent, setIncludeStudent] = useState(true);
  const [initialMessage, setInitialMessage] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const targets = useConversationTargets(mode, true, primaryValue);
  const creation = useCreateConversation();
  const withinHours = useSendingHours();
  const { ref, onKeyDown } = useDialog(onClose);

  const studentId = guardian ? primaryValue : secondaryValue;
  const noTeachers = guardian && primaryValue !== '' && !targets.secondaryLoading && !targets.secondaryError && targets.secondary.length === 0;
  const message = localError ?? creation.error;
  const ready = studentId !== '' && (!guardian || secondaryValue !== '') && initialMessage.trim() !== '';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creation.submitting || !withinHours) return;
    if (!ready) { setLocalError('Completa los datos y escribe el mensaje inicial.'); return; }
    setLocalError(null);
    const created = await creation.create({ studentId, teacherId: guardian ? secondaryValue : '', subject, includeStudent, initialMessage });
    if (created) { onCreated(created); onClose(); }
  };

  const primaryLabel = guardian ? 'Hijo' : 'Curso';
  const secondaryLabel = guardian ? 'Docente' : 'Alumno';
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="nueva-conversacion-titulo" onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs">
      <div ref={ref} className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-line">
        <div className="p-4 sm:p-5 border-b border-line flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-accent-soft text-accent shrink-0"><MessageSquarePlus size={18} aria-hidden="true" /></div>
            <div className="min-w-0">
              <h3 id="nueva-conversacion-titulo" className="text-base font-bold text-ink">Nueva conversación</h3>
              <p className="text-xs text-muted mt-0.5">{guardian ? 'Escribe a un docente de tu hijo.' : 'Escribe al apoderado de un alumno de tus cursos.'}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 text-muted hover:text-ink hover:bg-neutral rounded-lg shrink-0">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-ink">
              {primaryLabel} <span className="text-accent">*</span>
              <select aria-label={primaryLabel} data-autofocus value={primaryValue} disabled={targets.primaryLoading}
                onChange={e => { setPrimaryValue(e.target.value); setSecondaryValue(''); setLocalError(null); creation.clearError(); }} className={FIELD}>
                <option value="">{targets.primaryLoading ? 'Cargando...' : `Selecciona ${guardian ? 'un hijo' : 'un curso'}`}</option>
                {targets.primary.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {targets.primaryError && <span role="alert" className="block mt-1 text-[11px] font-normal text-accent">{targets.primaryError}</span>}
            </label>
            <label className="block text-xs font-bold text-ink">
              {secondaryLabel} <span className="text-accent">*</span>
              <select aria-label={secondaryLabel} value={secondaryValue} disabled={primaryValue === '' || targets.secondaryLoading || noTeachers}
                onChange={e => { setSecondaryValue(e.target.value); setLocalError(null); creation.clearError(); }} className={FIELD}>
                <option value="">{targets.secondaryLoading ? 'Cargando...' : `Selecciona ${guardian ? 'un docente' : 'un alumno'}`}</option>
                {targets.secondary.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {targets.secondaryError && <span role="alert" className="block mt-1 text-[11px] font-normal text-accent">{targets.secondaryError}</span>}
              {noTeachers && <span role="status" className="block mt-1 text-[11px] font-normal text-muted">Este alumno no tiene docentes disponibles para mensajería.</span>}
            </label>
          </div>

          <label className="block text-xs font-bold text-ink">
            Asunto (opcional)
            <input id="nueva-conversacion-asunto" type="text" maxLength={SUBJECT_MAX} value={subject} onChange={e => setSubject(e.target.value)} className={FIELD} />
          </label>

          <label className="flex items-center gap-2 text-xs font-bold text-ink">
            <input type="checkbox" checked={includeStudent} onChange={e => setIncludeStudent(e.target.checked)} className="accent-accent" />
            Incluir al alumno
          </label>

          <div>
            <label htmlFor="nueva-conversacion-mensaje" className="block text-xs font-bold text-ink mb-1.5">
              Mensaje inicial <span className="text-accent">*</span>
            </label>
            <textarea id="nueva-conversacion-mensaje" rows={4} maxLength={CONTENT_MAX} value={initialMessage}
              onChange={e => { setInitialMessage(e.target.value); setLocalError(null); }}
              className="w-full p-3 rounded-xl border border-line bg-white text-xs text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent resize-none" />
            <p className="text-[11px] text-muted text-right mt-1">{initialMessage.length}/{CONTENT_MAX} caracteres</p>
          </div>

          <AvisoHorarioMensajeria withinHours={withinHours} />
          {message && <p role="alert" className="p-3 bg-accent-soft text-accent rounded-xl text-xs font-medium">{message}</p>}

          <div className="flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} disabled={creation.submitting}
              className="px-4 py-2 rounded-xl border border-line bg-white hover:bg-neutral text-xs font-bold text-muted disabled:opacity-50">Cancelar</button>
            <button type="submit" disabled={creation.submitting || !withinHours || !ready}
              className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90 disabled:opacity-50 disabled:cursor-not-allowed">
              {creation.submitting ? 'Enviando...' : 'Iniciar conversación'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
