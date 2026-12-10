'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toCaptureErrorView, toCaptureView, type CaptureView } from '@/adapters/deviceAttendanceAdapter';
import { APP_MODE, type AppMode } from '@/config/appConfig';
import { DEVICE_READ_MAX_MS, DEVICE_READ_MIN_MS, DEVICE_RESULT_MS, DEVICE_STUDENT_CODE_MAX } from '@/config/deviceConfig';
import { deviceAttendanceService, deviceErrorKind, isDeviceRequestCanceled } from '@/services/device/deviceAttendanceService';
import { deviceTokenStore } from '@/services/device/deviceTokenStore';

export type CapturePhase = 'idle' | 'reading' | 'result';

export interface UseDeviceCaptureOptions {
  /** Bloque del horario con la sesión vigente; `null` si no hay (fuera de MOCK): no se envía ninguna captura. */
  scheduleId: number | null;
  /** Probabilidad (0 a 1) de que la lectura simulada resulte rechazada. */
  rejectionRate: number;
  /** El backend respondió 401 a una captura: el dispositivo quedó revocado. */
  onRevoked: () => void;
  /** Solo para pruebas. Modo de ejecución contra el que se comprueba que la captura exista (por defecto, el real). */
  mode?: AppMode;
  /** Solo para pruebas. */
  random?: () => number;
  now?: () => number;
}

export interface UseDeviceCapture {
  phase: CapturePhase;
  view: CaptureView | null;
  /** Hay una sesión contra la que registrar. Si es falso la pantalla muestra «La captura aún no está disponible en este lector». */
  available: boolean;
  capture: (studentCode: string) => Promise<void>;
}

const clock = () => performance.now();

/**
 * Lectura simulada y captura (FRONT #183). Un candado síncrono (`useRef`) impide un segundo envío mientras hay una lectura en
 * curso, aunque React aún no haya deshabilitado el botón. La lectura dura 800 a 1800 ms; ese tiempo, medido con `performance.now()`,
 * es el `latencyMs` enviado. Sin reintento automático: un fallo se muestra y la persona decide. El resultado se limpia a los 4 s.
 * SECURITY: ningún mensaje contiene el código del alumno ni la credencial.
 * TODO(BACK #213): `scheduleId` solo existe en MOCK; falta el endpoint que entregue la sesión vigente al lector.
 */
export function useDeviceCapture({ scheduleId, rejectionRate, onRevoked, mode = APP_MODE, random = Math.random, now = clock }: UseDeviceCaptureOptions): UseDeviceCapture {
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [view, setView] = useState<CaptureView | null>(null);
  // DECISION(#183): defensa en profundidad de D10. Mientras no exista el endpoint de sesión vigente (TODO(BACK #213)),
  // fuera de MOCK no se envía ninguna captura aunque el llamador entregue un `scheduleId`.
  const available = scheduleId !== null && mode === 'MOCK';
  const lock = useRef(false);
  const alive = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const timers = useRef<{ read?: ReturnType<typeof setTimeout>; result?: ReturnType<typeof setTimeout> }>({});

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      controller.current?.abort();
      clearTimeout(pending.read);
      clearTimeout(pending.result);
    };
  }, []);

  const capture = useCallback(async (rawCode: string) => {
    if (!available || scheduleId === null || lock.current) return;
    const studentCode = rawCode.trim();
    const show = (next: CaptureView) => {
      if (!alive.current) return;
      setView(next);
      setPhase('result');
      clearTimeout(timers.current.result);
      timers.current.result = setTimeout(() => { setPhase('idle'); setView(null); }, DEVICE_RESULT_MS);
    };
    if (studentCode.length < 1 || studentCode.length > DEVICE_STUDENT_CODE_MAX) { show(toCaptureErrorView('invalid')); return; }

    lock.current = true;
    clearTimeout(timers.current.result);
    setView(null);
    setPhase('reading');
    const ctl = new AbortController();
    controller.current = ctl;
    const sentToken = deviceTokenStore.current();
    try {
      const started = now();
      await new Promise<void>((resolve) => {
        timers.current.read = setTimeout(resolve, DEVICE_READ_MIN_MS + random() * (DEVICE_READ_MAX_MS - DEVICE_READ_MIN_MS));
      });
      if (!alive.current) return;
      const latencyMs = Math.max(0, Math.round(now() - started));
      // DECISION(#183): el resultado lo decide el cliente según la tasa de rechazo simulada (D5). Ver docs/modulos/dispositivo-lector-simulado.md.
      const result = random() < rejectionRate ? 'FAILURE' : 'SUCCESS';
      const response = await deviceAttendanceService.capture({ scheduleId, studentCode, result, latencyMs }, ctl.signal);
      show(toCaptureView(response));
    } catch (error) {
      if (isDeviceRequestCanceled(error) || !alive.current) return;
      const kind = deviceErrorKind(error);
      if (kind === 'unauthorized') {
        // B1: solo se revoca si la credencial guardada es la que llevó la petición; si otra pestaña la reemplazó, se pide repetir la lectura.
        if (deviceTokenStore.clearIfMatches(sentToken)) { onRevoked(); return; }
        show(toCaptureErrorView('server'));
        return;
      }
      show(toCaptureErrorView(kind));
    } finally {
      lock.current = false;
      controller.current = null;
      if (alive.current) setPhase(current => (current === 'reading' ? 'idle' : current));
    }
  }, [available, scheduleId, rejectionRate, onRevoked, random, now]);

  return { phase, view, available, capture };
}
