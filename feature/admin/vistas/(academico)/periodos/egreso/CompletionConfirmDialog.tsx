'use client';

import { SectionDialog, secondaryButtonClass, primaryButtonClass } from '../../secciones/sectionUi';

/** Confirmación simple (sí/no) para finalizar una o varias matrículas (FRONT #202). */
export default function CompletionConfirmDialog({ title, confirmLabel, onCancel, onConfirm, children }: {
  title: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void; children: React.ReactNode;
}) {
  return <SectionDialog title={title} busy={false} onClose={onCancel}>
    <form aria-label={title} noValidate className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); onConfirm(); }}>
      {children}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>No, cancelar</button>
        <button type="submit" className={primaryButtonClass}>{confirmLabel}</button>
      </div>
    </form>
  </SectionDialog>;
}
