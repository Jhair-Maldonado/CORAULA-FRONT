'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toCaptureErrorView, toCaptureView, toSessionErrorMessage, type CaptureView } from '@/adapters/deviceAttendanceAdapter';
import { DEVICE_READ_MAX_MS, DEVICE_READ_MIN_MS, DEVICE_RESULT_MS, DEVICE_STUDENT_CODE_MAX } from '@/config/deviceConfig';
import { deviceAttendanceService, deviceErrorKind, deviceRetryAfterMs, isDeviceRequestCanceled } from '@/services/device/deviceAttendanceService';
import { deviceTokenStore } from '@/services/device/deviceTokenStore';
import type { DeviceAttendanceSession } from '@/types/deviceAttendanceApi';

export type CapturePhase = 'idle' | 'reading' | 'result';
export type DeviceSessionPhase = 'loading' | 'open' | 'closed' | 'error';

export interface UseDeviceCaptureOptions {
  rejectionRate: number;
  onRevoked: () => void;
  /** Solo para pruebas de la lectura simulada. */
  random?: () => number;
  now?: () => number;
}

export interface UseDeviceCapture {
  phase: CapturePhase;
  view: CaptureView | null;
  available: boolean;
  session: DeviceAttendanceSession | null;
  sessionPhase: DeviceSessionPhase;
  sessionMessage: string;
  retrySeconds: number;
  refreshSession: () => Promise<void>;
  capture: (studentCode: string) => Promise<boolean>;
}

const clock = () => performance.now();

/**
 * Consulta inicial y manual, lectura simulada y revalidación justo antes del envío (FRONT #230).
 * Un candado síncrono cubre consulta, lectura y captura. Ningún fallo reenvía ni reconsulta automáticamente.
 * El horario procede exclusivamente del canal del dispositivo, también en MOCK.
 */
export function useDeviceCapture({ rejectionRate, onRevoked, random = Math.random, now = clock }: UseDeviceCaptureOptions): UseDeviceCapture {
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [view, setView] = useState<CaptureView | null>(null);
  const [session, setSession] = useState<DeviceAttendanceSession | null>(null);
  const [sessionPhase, setSessionPhase] = useState<DeviceSessionPhase>('loading');
  const [sessionMessage, setSessionMessage] = useState('Consultando clase...');
  const [retrySeconds, setRetrySeconds] = useState(0);
  const currentSession = useRef<DeviceAttendanceSession | null>(null);
  const sessionReady = useRef(false);
  const lock = useRef(false);
  const alive = useRef(false);
  const retryDeadline = useRef(0);
  const revoke = useRef(onRevoked);
  useEffect(() => { revoke.current = onRevoked; }, [onRevoked]);
  const controller = useRef<AbortController | null>(null);
  const timers = useRef<{ read?: ReturnType<typeof setTimeout>; result?: ReturnType<typeof setTimeout>; retry?: ReturnType<typeof setTimeout> }>({});

  const applySession = useCallback((next: DeviceAttendanceSession) => {
    currentSession.current = next;
    sessionReady.current = next.open;
    setSession(next);
    setSessionPhase(next.open ? 'open' : 'closed');
    setSessionMessage(next.open ? '' : 'No hay clase abierta');
  }, []);

  const sessionError = useCallback((error: unknown, sentToken: string | null) => {
    sessionReady.current = false;
    currentSession.current = null;
    setSession(null);
    setSessionPhase('error');
    const kind = deviceErrorKind(error);
    setSessionMessage(toSessionErrorMessage(kind));
    if (kind === 'unauthorized' && deviceTokenStore.clearIfMatches(sentToken)) revoke.current();
    if (kind === 'rateLimited') {
      const delay = deviceRetryAfterMs(error);
      retryDeadline.current = Date.now() + delay;
      clearTimeout(timers.current.retry);
      const tick = () => {
        if (!alive.current) return;
        const remaining = Math.max(0, Math.ceil((retryDeadline.current - Date.now()) / 1000));
        setRetrySeconds(remaining);
        // Solo actualiza la espera visible; nunca hace peticiones.
        if (remaining > 0) timers.current.retry = setTimeout(tick, Math.min(1000, retryDeadline.current - Date.now()));
      };
      tick();
    }
  }, []);

  const refreshSession = useCallback(async () => {
    if (!alive.current || lock.current || Date.now() < retryDeadline.current) return;
    lock.current = true;
    sessionReady.current = false;
    setSessionPhase('loading');
    setSessionMessage('Consultando clase...');
    setView(null);
    setPhase('idle');
    clearTimeout(timers.current.result);
    const ctl = new AbortController();
    controller.current = ctl;
    const sentToken = deviceTokenStore.current();
    try {
      const next = await deviceAttendanceService.session(ctl.signal);
      if (!alive.current || ctl.signal.aborted) return;
      if (sentToken !== deviceTokenStore.current()) throw new Error('La credencial cambió.');
      applySession(next);
    } catch (error) {
      if (alive.current && !ctl.signal.aborted && !isDeviceRequestCanceled(error)) sessionError(error, sentToken);
    } finally {
      if (controller.current === ctl) { lock.current = false; controller.current = null; }
    }
  }, [applySession, sessionError]);

  useEffect(() => {
    alive.current = true;
    void refreshSession();
    const pending = timers.current;
    return () => {
      alive.current = false;
      controller.current?.abort();
      controller.current = null;
      lock.current = false;
      clearTimeout(pending.read);
      clearTimeout(pending.result);
      clearTimeout(pending.retry);
    };
  }, [refreshSession]);

  const capture = useCallback(async (rawCode: string) => {
    const displayed = currentSession.current;
    if (!alive.current || !sessionReady.current || !displayed?.open || lock.current || Date.now() < retryDeadline.current) return false;
    const studentCode = rawCode.trim();
    const show = (next: CaptureView) => {
      if (!alive.current) return false;
      setView(next);
      setPhase('result');
      clearTimeout(timers.current.result);
      timers.current.result = setTimeout(() => { setPhase('idle'); setView(null); }, DEVICE_RESULT_MS);
    };
    if (studentCode.length < 1 || studentCode.length > DEVICE_STUDENT_CODE_MAX) { show(toCaptureErrorView('invalid')); return false; }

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
      if (!alive.current || ctl.signal.aborted) return false;
      const latencyMs = Math.max(0, Math.round(now() - started));
      let next: DeviceAttendanceSession;
      try {
        next = await deviceAttendanceService.session(ctl.signal);
      } catch (error) {
        if (!ctl.signal.aborted && alive.current && !isDeviceRequestCanceled(error)) sessionError(error, sentToken);
        return false;
      }
      if (!alive.current || ctl.signal.aborted) return false;
      if (sentToken !== deviceTokenStore.current()) { sessionError(new Error('La credencial cambió.'), sentToken); return false; }
      applySession(next);
      if (!next.open) return false;
      if (next.scheduleId !== displayed.scheduleId) {
        setSessionMessage('La clase cambió. Revisa el curso y el horario y pulsa Registrar de nuevo.');
        return false;
      }
      const result = random() < rejectionRate ? 'FAILURE' : 'SUCCESS';
      const response = await deviceAttendanceService.capture({ scheduleId: next.scheduleId, studentCode, result, latencyMs }, ctl.signal);
      if (alive.current && !ctl.signal.aborted) { show(toCaptureView(response)); return true; }
    } catch (error) {
      if (isDeviceRequestCanceled(error) || !alive.current || ctl.signal.aborted) return false;
      const kind = deviceErrorKind(error);
      if (kind === 'closed') { applySession({ open: false }); return false; }
      if (kind === 'unauthorized' || kind === 'rateLimited') { sessionError(error, sentToken); return false; }
      show(toCaptureErrorView(kind));
    } finally {
      if (controller.current === ctl) { lock.current = false; controller.current = null; }
      if (alive.current && !ctl.signal.aborted) setPhase(current => (current === 'reading' ? 'idle' : current));
    }
    return false;
  }, [rejectionRate, random, now, applySession, sessionError]);

  return {
    phase, view, available: sessionPhase === 'open' && retrySeconds === 0,
    session, sessionPhase, sessionMessage, retrySeconds, refreshSession, capture,
  };
}
