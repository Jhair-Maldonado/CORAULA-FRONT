'use client';

import { SectionDialog, Failure, primaryButtonClass, secondaryButtonClass } from '../../secciones/sectionUi';

/**
 * Confirmación para reenviar las credenciales del alumno a su apoderado principal (BACK #163). No pide motivo, no muestra el
 * correo ni ninguna contraseña: la nueva contraseña temporal viaja solo por correo al apoderado principal.
 * `guardianName` es el apoderado principal activo del detalle del alumno, o `null` si el perfil no muestra uno.
 */
export default function ResendCredentialsDialog({ studentName, guardianName, busy, error, onCancel, onConfirm }: {
  studentName: string; guardianName: string | null; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void;
}) {
  return <SectionDialog title="Reenviar credenciales al apoderado" busy={busy} onClose={onCancel}>
    <form noValidate className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); if (!busy) onConfirm(); }}>
      <p className="text-sm font-bold break-words">{studentName}</p>
      {guardianName
        ? <p className="text-sm text-ink break-words">Se programará el envío de nuevas credenciales al apoderado principal: <strong>{guardianName}</strong>.</p>
        : <p className="text-sm text-ink">El perfil no muestra un apoderado principal activo; el servidor lo verificará al enviar.</p>}
      <p className="text-xs text-ink bg-accent-soft border border-line rounded-xl p-3">
        La contraseña anterior del alumno dejará de funcionar y deberá cambiar la nueva al ingresar. La acción quedará registrada en auditoría.
      </p>
      {error && <Failure message={error} />}
      {busy && <p role="status" className="text-xs text-muted">Programando el envío...</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButtonClass} disabled={busy} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={primaryButtonClass} disabled={busy}>Reenviar credenciales</button>
      </div>
    </form>
  </SectionDialog>;
}
