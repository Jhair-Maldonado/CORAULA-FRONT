import { AlertCircleIcon } from 'hugeicons-react';

/**
 * Clases compartidas por la vista de dispositivos de asistencia (solo tokens de globals.css).
 * DECISION(#184): replica el patrón de Auditoría (`estilosAuditoria.tsx`, `ReviewAlertDialog.tsx`) porque el `Modal` compartido no
 * atrapa el foco; extraerlo a un componente común queda como pendiente (ver docs/modulos/docente-inicio-asistencia.md).
 */
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
export const button = `min-h-10 px-4 py-2 rounded-xl border border-line text-xs font-bold hover:bg-neutral disabled:opacity-40 disabled:cursor-not-allowed ${focus}`;
export const primaryButton = `${button} bg-accent text-white border-accent hover:bg-accent/90`;
export const input = `w-full min-h-10 rounded-xl border border-line bg-neutral/40 px-3 py-2 text-xs text-ink ${focus}`;

/** Aviso de error con «Reintentar». */
export function ErrorNotice({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className="p-4 border border-line rounded-xl bg-white text-ink text-xs">
    <p className="flex items-center gap-2"><AlertCircleIcon size={18} aria-hidden="true" className="text-accent shrink-0" />{message}</p>
    <button type="button" onClick={retry} className={`${button} mt-3`}>Reintentar</button>
  </div>;
}
