'use client';

import { useState } from 'react';
import { SectionDialog, inputClass, labelClass, secondaryButtonClass, destructiveButtonClass, Failure } from '../../secciones/sectionUi';

/**
 * Confirmación del egreso (FRONT #202). DECISION(#202): para evitar un clic por costumbre se pide escribir el número de alumnos
 * afectados y marcar «Entiendo que el egreso es irreversible»; «Confirmar egreso» queda deshabilitado hasta cumplir ambos.
 */
export default function GraduationConfirmDialog({ studentCount, countLabel, busy, onCancel, onConfirm }: {
  studentCount: number; countLabel: string; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [validation, setValidation] = useState('');
  const numberOk = typed.trim() === String(studentCount);
  const ready = numberOk && understood;
  return <SectionDialog title="Confirmar egreso" busy={busy} onClose={onCancel}>
    <form aria-label="Confirmación del egreso" noValidate className="flex flex-col gap-4" onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      if (!ready) { setValidation('Escribe la cantidad de alumnos y marca la casilla para confirmar.'); return; }
      onConfirm();
    }}>
      <p className="text-sm">Se egresará a <strong>{countLabel}</strong> de 5.º de secundaria.</p>
      <p className="text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3">
        El egreso es irreversible: la cuenta de cada alumno egresado queda deshabilitada y no recupera el acceso. El apoderado principal conserva
        un mes calendario de lectura de la asistencia histórica y de las libretas publicadas. Si algo cambió desde la vista previa, no se egresa a nadie.
      </p>
      <label className={labelClass}>Escribe {studentCount} para confirmar
        <input inputMode="numeric" autoComplete="off" value={typed} disabled={busy} aria-invalid={validation && !numberOk ? true : undefined}
          aria-describedby={validation ? 'graduation-validation' : undefined}
          className={`${inputClass} normal-case tracking-normal`} onChange={event => { setTyped(event.target.value); setValidation(''); }} />
      </label>
      <label className="text-xs font-bold text-rose-800 flex gap-2 items-center"><input aria-label="Entiendo que el egreso es irreversible" type="checkbox" checked={understood} disabled={busy}
        onChange={event => { setUnderstood(event.target.checked); setValidation(''); }} />Entiendo que el egreso es irreversible.</label>
      {validation && <div id="graduation-validation"><Failure message={validation} /></div>}
      {busy && <p role="status" className="text-xs text-muted">Egresando alumnos...</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButtonClass} disabled={busy} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={destructiveButtonClass} disabled={busy || !ready}>Confirmar egreso</button>
      </div>
    </form>
  </SectionDialog>;
}
