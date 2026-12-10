'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEVICE_TOKEN_STORAGE_KEY, deviceTokenStore } from '@/services/device/deviceTokenStore';

/** `loading`: aún no se leyó el almacenamiento (evita parpadear la pantalla de activación en el primer render). */
export type DeviceCredentialStatus = 'loading' | 'none' | 'active' | 'revoked';

export interface UseDeviceToken {
  status: DeviceCredentialStatus;
  /** La credencial se validó y se guardó (tras activar). */
  markActive: () => void;
  /** El backend respondió 401: se borra la credencial y se pide emparejar de nuevo. */
  markRevoked: () => void;
  /** «Olvidar este dispositivo»: borra solo la credencial del lector, no la sesión de usuario. */
  forget: () => void;
  /** Vuelve a la pantalla de activación (desde «revocado»). */
  restart: () => void;
}

/**
 * Presencia de la credencial del lector (FRONT #183). Solo expone un estado: la credencial no sale de `deviceTokenStore`.
 * Reacciona al borrado hecho desde otra pestaña.
 */
export function useDeviceToken(): UseDeviceToken {
  const [status, setStatus] = useState<DeviceCredentialStatus>('loading');

  useEffect(() => {
    setStatus(deviceTokenStore.get() ? 'active' : 'none');
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEVICE_TOKEN_STORAGE_KEY || event.key === null) setStatus(deviceTokenStore.get() ? 'active' : 'none');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const markActive = useCallback(() => setStatus('active'), []);
  const markRevoked = useCallback(() => { deviceTokenStore.clear(); setStatus('revoked'); }, []);
  const forget = useCallback(() => { deviceTokenStore.clear(); setStatus('none'); }, []);
  const restart = useCallback(() => setStatus('none'), []);
  return { status, markActive, markRevoked, forget, restart };
}
