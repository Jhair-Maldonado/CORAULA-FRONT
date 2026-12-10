'use client';

import { useEffect } from 'react';

interface WakeLockSentinelLike { release: () => Promise<void> }
interface WakeLockLike { request: (type: 'screen') => Promise<WakeLockSentinelLike> }

/**
 * Mantiene la pantalla encendida mientras el lector está visible (D8 de FRONT #183). Es opcional: sin soporte del navegador o con
 * la solicitud rechazada no hace nada ni muestra errores. El sistema libera el bloqueo al ocultar la pestaña; se vuelve a pedir
 * al regresar.
 */
export function useDeviceWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined') return;
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return;
    let disposed = false;
    let sentinel: WakeLockSentinelLike | null = null;
    let acquiring = false;

    const acquire = async () => {
      if (acquiring || sentinel) return;
      acquiring = true;
      try {
        const next = await wakeLock.request('screen');
        if (disposed) { void next.release().catch(() => undefined); return; }
        sentinel = next;
      } catch { /* sin permiso o sin soporte: se ignora */ } finally { acquiring = false; }
    };
    const onVisibility = () => { if (document.visibilityState === 'visible' && !sentinel) void acquire(); else if (document.visibilityState === 'hidden') sentinel = null; };

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
      sentinel = null;
    };
  }, [enabled]);
}
