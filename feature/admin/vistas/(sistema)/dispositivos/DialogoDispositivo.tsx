'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Cancel01Icon } from 'hugeicons-react';
import { button } from './estilosDispositivos';

interface DialogoDispositivoProps {
  titleId: string;
  title: string;
  /** Con `true` no se puede cerrar (por ejemplo, mientras se envía). */
  busy?: boolean;
  /** Etiqueta de la X; obligatoria si el diálogo es descartable. */
  closeLabel: string;
  /**
   * Con `false` el diálogo no se cierra con Escape ni tiene X: solo se sale con su propio botón (por ejemplo, el código de un solo uso,
   * que no debe perderse por una pulsación accidental).
   */
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Diálogo modal accesible de la vista de dispositivos: mueve el foco al abrir, lo devuelve al cerrar, lo mantiene dentro
 * con Tab, bloquea el desplazamiento del fondo y se cierra con Escape (salvo que esté ocupado).
 */
export function DialogoDispositivo({ titleId, title, busy = false, closeLabel, dismissible = true, onClose, children }: DialogoDispositivoProps) {
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-xs p-4">
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={busy}
      className="w-full max-w-lg min-w-0 max-h-[90vh] overflow-y-auto rounded-2xl border border-line border-t-4 border-t-accent bg-white p-5 sm:p-6 shadow-xl text-ink"
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy && dismissible) { event.stopPropagation(); onClose(); }
        if (event.key === 'Tab') {
          const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)');
          if (!nodes?.length) { event.preventDefault(); return; }
          const first = nodes[0], last = nodes[nodes.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
        }
      }}>
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3 mb-4">
        <h2 id={titleId} className="text-base font-bold">{title}</h2>
        {dismissible && <button type="button" onClick={onClose} disabled={busy} aria-label={closeLabel} className={`${button} shrink-0 px-3`}><Cancel01Icon size={18} aria-hidden="true" /></button>}
      </div>
      {children}
    </div>
  </div>;
}
