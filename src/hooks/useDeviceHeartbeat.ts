'use client';

import { useEffect, useState } from 'react';
import { toDeviceName } from '@/adapters/deviceAttendanceAdapter';
import { DEVICE_HEARTBEAT_BACKOFF_MS, DEVICE_HEARTBEAT_INTERVAL_MS } from '@/config/deviceConfig';
import { deviceAttendanceService, deviceErrorKind } from '@/services/device/deviceAttendanceService';
import { deviceTokenStore } from '@/services/device/deviceTokenStore';

/** starting: primer latido en curso; online: el último latido funcionó; offline: el último falló (banner «Sin conexión»). */
export type HeartbeatPhase = 'starting' | 'online' | 'offline';

export interface UseDeviceHeartbeat {
  phase: HeartbeatPhase;
  deviceName: string | null;
}

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/**
 * Latido del lector (D8 de FRONT #183). Latido inmediato al montar, luego cada 30 s. Con la pestaña oculta se pausa (y se cancela
 * el latido en curso); al volver visible o al recuperar la red (evento `online`) se envía uno enseguida. Tras un fallo reintenta a
 * los 30 s y después cada 60 s (tope). Un 401 borra la credencial y avisa con `onRevoked`: el lector deja de latir.
 * Cancela peticiones y temporizadores al desmontar o al deshabilitarse (`enabled`).
 */
export function useDeviceHeartbeat(enabled: boolean, onRevoked: () => void): UseDeviceHeartbeat {
  const [phase, setPhase] = useState<HeartbeatPhase>('starting');
  const [deviceName, setDeviceName] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let failures = 0;
    setPhase('starting');

    const clearTimer = () => { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } };
    const schedule = (ms: number) => { clearTimer(); timer = setTimeout(() => { void tick(); }, ms); };

    async function tick(): Promise<void> {
      clearTimer();
      if (disposed || controller || isHidden()) return;
      const ctl = new AbortController();
      controller = ctl;
      const sentToken = deviceTokenStore.current();
      try {
        const view = await deviceAttendanceService.heartbeat(ctl.signal);
        if (disposed || ctl.signal.aborted) return;
        failures = 0;
        setDeviceName(toDeviceName(view));
        setPhase('online');
        schedule(DEVICE_HEARTBEAT_INTERVAL_MS);
      } catch (error) {
        if (disposed || ctl.signal.aborted) return;
        if (deviceErrorKind(error) === 'unauthorized') {
          // B1: si otra pestaña ya guardó una credencial distinta, la del 401 era obsoleta: no se borra ni se revoca; se reintenta con la nueva.
          if (!deviceTokenStore.clearIfMatches(sentToken)) { schedule(0); return; }
          disposed = true;
          onRevoked();
          return;
        }
        failures += 1;
        setPhase('offline');
        schedule(failures <= 1 ? DEVICE_HEARTBEAT_INTERVAL_MS : DEVICE_HEARTBEAT_BACKOFF_MS);
      } finally {
        if (controller === ctl) controller = null;
      }
    }

    const onVisibility = () => {
      if (isHidden()) {
        clearTimer();
        controller?.abort();
        controller = null;
      } else {
        void tick();
      }
    };
    const onOnline = () => { void tick(); };
    const onOffline = () => setPhase('offline');

    void tick();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
    }
    return () => {
      disposed = true;
      clearTimer();
      controller?.abort();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      }
    };
  }, [enabled, onRevoked]);

  return { phase, deviceName };
}
