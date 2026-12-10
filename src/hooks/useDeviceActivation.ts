'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { TOKEN_FORMAT_MESSAGE, toActivationErrorMessage } from '@/adapters/deviceAttendanceAdapter';
import { deviceAttendanceService, deviceErrorKind, isDeviceRequestCanceled } from '@/services/device/deviceAttendanceService';
import { deviceTokenStore, isDeviceTokenFormat } from '@/services/device/deviceTokenStore';

export type ActivationOutcome = { ok: true } | { ok: false; message: string };

export interface UseDeviceActivation {
  pending: boolean;
  error: string | null;
  activate: (rawToken: string) => Promise<ActivationOutcome>;
  clearError: () => void;
}

/**
 * Activa el lector con el código pegado (D3 de FRONT #183): valida el formato, prueba la credencial con un latido y solo si el
 * backend la acepta la guarda. SECURITY: el código nunca aparece en el estado del hook, en los mensajes ni en la consola; los
 * errores son textos fijos. Un candado síncrono impide dos activaciones simultáneas.
 */
export function useDeviceActivation(): UseDeviceActivation {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; controller.current?.abort(); deviceTokenStore.discardCandidate(); };
  }, []);

  const activate = useCallback(async (rawToken: string): Promise<ActivationOutcome> => {
    const token = rawToken.trim();
    if (!isDeviceTokenFormat(token)) {
      setError(TOKEN_FORMAT_MESSAGE);
      return { ok: false, message: TOKEN_FORMAT_MESSAGE };
    }
    if (lock.current) return { ok: false, message: '' };
    lock.current = true;
    setPending(true);
    setError(null);
    const ctl = new AbortController();
    controller.current = ctl;
    const fail = (message: string): ActivationOutcome => {
      deviceTokenStore.discardCandidate();
      if (alive.current) setError(message);
      return { ok: false, message };
    };
    try {
      deviceTokenStore.tryCandidate(token);
      await deviceAttendanceService.heartbeat(ctl.signal);
      if (!deviceTokenStore.commitCandidate()) return fail('No se pudo guardar el código en este navegador.');
      return { ok: true };
    } catch (cause) {
      if (isDeviceRequestCanceled(cause)) { deviceTokenStore.discardCandidate(); return { ok: false, message: '' }; }
      return fail(toActivationErrorMessage(deviceErrorKind(cause)));
    } finally {
      lock.current = false;
      controller.current = null;
      if (alive.current) setPending(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { pending, error, activate, clearError };
}
