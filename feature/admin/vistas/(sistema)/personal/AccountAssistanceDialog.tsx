'use client';

import { useState } from 'react';
import { assistanceReasonValidation, maxAssistanceReasonLength } from '@/services/admin/accountAssistanceService';
import { SectionDialog, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, Failure } from '../../(academico)/secciones/sectionUi';

/** Operación sobre una cuenta con motivo: desbloquear o restablecer la contraseña. */
export type AccountAssistanceDialogKind = 'unlock' | 'reset';

const labels: Record<AccountAssistanceDialogKind, { title: string; confirm: string; busy: string; effects: string }> = {
  unlock: {
    title: 'Desbloquear cuenta',
    confirm: 'Desbloquear cuenta',
    busy: 'Desbloqueando la cuenta...',
    effects: 'Se cerrarán todas las sesiones abiertas de la cuenta, aunque no estuviera bloqueada: no hay un indicador de bloqueo. La contraseña no cambia.',
  },
  reset: {
    title: 'Restablecer contraseña',
    confirm: 'Restablecer contraseña',
    busy: 'Programando el envío...',
    effects: 'Se enviará una contraseña temporal al correo de la cuenta. La contraseña anterior dejará de funcionar, se cerrarán todas sus sesiones y deberá cambiarla al ingresar.',
  },
};

/**
 * Diálogo de confirmación con motivo para Desbloquear y Restablecer contraseña (BACK #163). Nunca pide ni muestra
 * contraseñas: la temporal viaja solo por correo. Lo usan la vista de Personal y el perfil del docente.
 */
export default function AccountAssistanceDialog({ kind, name, email, busy, error, onCancel, onConfirm }: {
  kind: AccountAssistanceDialogKind; name: string; email: string; busy: boolean; error: string;
  onCancel: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const text = labels[kind];
  return <SectionDialog title={text.title} busy={busy} onClose={onCancel}>
    <form noValidate className="flex flex-col gap-4" onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      const invalid = assistanceReasonValidation(reason);
      if (invalid) { setValidation(invalid); return; }
      setValidation('');
      onConfirm(reason.trim());
    }}>
      <p className="text-sm font-bold break-words">{name}<span className="block text-xs font-medium text-muted">{email}</span></p>
      <p className="text-xs text-ink bg-accent-soft border border-line rounded-xl p-3">{text.effects} La acción quedará registrada en auditoría.</p>
      <label className={labelClass}>Motivo<textarea aria-label="Motivo" aria-describedby="account-assistance-reason-help" aria-invalid={validation ? true : undefined} required
        maxLength={maxAssistanceReasonLength} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} rows={4} className={inputClass} /></label>
      <p id="account-assistance-reason-help" className="text-xs text-muted">Obligatorio; máximo {maxAssistanceReasonLength} caracteres ({reason.trim().length}/{maxAssistanceReasonLength}).</p>
      {(validation || error) && <Failure message={validation || error} />}
      {busy && <p role="status" className="text-xs text-muted">{text.busy}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButtonClass} disabled={busy} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={primaryButtonClass} disabled={busy}>{text.confirm}</button>
      </div>
    </form>
  </SectionDialog>;
}
