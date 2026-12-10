'use client';

import { useEffect, useRef } from 'react';
import { Alert02Icon } from 'hugeicons-react';
import { card, hint, primaryButton } from './estilosDispositivo';

/**
 * Estado «revocado»: el backend rechazó la credencial (401). Ya se borró; se pide un código nuevo a la Dirección.
 * El título recibe el foco al montar; el aviso va en una región `role="alert"` separada (un `h1` no admite ese rol).
 */
export default function VistaDispositivoRevocado({ onRestart }: { onRestart: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return <section className={card} aria-labelledby="device-revoked-title">
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="w-16 h-16 rounded-full bg-accent-soft text-accent flex items-center justify-center"><Alert02Icon size={32} aria-hidden="true" /></span>
      <h1 id="device-revoked-title" ref={title} tabIndex={-1} className="text-xl font-bold text-ink focus:outline-none">Este lector fue revocado</h1>
      <div role="alert"><p className={hint}>El código ya no es válido. Pide a la Dirección que empareje el dispositivo de nuevo y activa el lector con el código nuevo.</p></div>
    </div>
    <button type="button" onClick={onRestart} className={primaryButton}>Activar con un código nuevo</button>
  </section>;
}
