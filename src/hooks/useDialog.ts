'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Foco de un diálogo modal: al montarse enfoca el elemento con `data-autofocus` que no esté deshabilitado, si no el primer
 * enfocable y, si no hay ninguno, el propio contenedor (`tabIndex=-1`) para que Escape y Tab sigan dentro del diálogo.
 * Mantiene el Tab dentro, cierra con Escape y devuelve el foco a quien lo tenía al desmontarse.
 * Úsalo en un componente que solo se monta mientras el diálogo está abierto.
 */
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const root = ref.current;
    let target = root?.querySelector?.<HTMLElement>('[data-autofocus]:not([disabled])') ?? root?.querySelectorAll?.<HTMLElement>(FOCUSABLE)[0];
    if (!target && root) { root.tabIndex = -1; target = root; }
    target?.focus?.();
    return () => { previous?.focus?.(); };
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(ref.current?.querySelectorAll?.<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) { event.preventDefault(); ref.current?.focus?.(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    // Un elemento fuera de la lista (título con tabIndex -1, contenedor) también devuelve el foco al extremo opuesto.
    const outside = !items.includes(active as HTMLElement);
    if (event.shiftKey && (active === first || outside)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || outside)) { event.preventDefault(); first.focus(); }
  };

  return { ref, onKeyDown };
}
