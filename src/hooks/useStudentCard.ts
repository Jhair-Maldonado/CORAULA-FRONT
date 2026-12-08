'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isCancel } from 'axios';
import { studentReadErrorMessage, type StudentReadSubject } from '@/services/student/studentErrors';

/** Estado de una consulta del portal del Alumno: carga, datos o un mensaje propio de error. */
export type CardState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

export interface StudentCard<T> {
  state: CardState<T>;
  /** Vuelve a pedir solo esta consulta («Reintentar»). */
  reload: () => void;
}

/**
 * Ejecuta `load` cuando `enabled` es verdadero y devuelve su estado. Cada llamada usa su propio `AbortController`,
 * que se cancela al desmontar, al cambiar `loadKey` o al reintentar. El error se traduce a un mensaje propio
 * (`studentReadErrorMessage`), nunca al texto del servidor.
 * @param loadKey Cambia cuando la consulta debe repetirse sola (p. ej. al cambiar de mes).
 * @param describeError Traductor propio del error; si falta se usa `studentReadErrorMessage(error, subject)`.
 */
export function useStudentCard<T>(enabled: boolean, subject: StudentReadSubject, load: (signal: AbortSignal) => Promise<T>, loadKey = '', describeError?: (error: unknown) => string): StudentCard<T> {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ revision: number; loadKey: string; state: CardState<T> } | null>(null);
  const loadRef = useRef(load);
  const describeRef = useRef(describeError);
  useEffect(() => { loadRef.current = load; describeRef.current = describeError; });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    loadRef.current(controller.signal).then(
      data => { if (!controller.signal.aborted) setResult({ revision, loadKey, state: { status: 'ready', data } }); },
      (error: unknown) => {
        if (controller.signal.aborted || isCancel(error)) return;
        setResult({ revision, loadKey, state: { status: 'error', message: describeRef.current ? describeRef.current(error) : studentReadErrorMessage(error, subject) } });
      },
    );
    return () => controller.abort();
  }, [enabled, revision, loadKey, subject]);

  const reload = useCallback(() => setRevision(n => n + 1), []);
  const state: CardState<T> = result && result.revision === revision && result.loadKey === loadKey ? result.state : { status: 'loading' };
  return { state, reload };
}

export interface StudentClockOptions {
  /** Reloj inyectable para las pruebas. */
  clock?: () => Date;
  /** Cada cuántos ms se recalcula «ahora» (0 lo desactiva). */
  tickMs?: number;
}

const defaultClock = () => new Date();

/** «Ahora» que se refresca cada minuto, para que «En curso» y «Siguiente» sigan al reloj de Lima. */
export function useStudentClock({ clock = defaultClock, tickMs = 60_000 }: StudentClockOptions = {}): Date {
  const [now, setNow] = useState<Date>(() => clock());
  useEffect(() => {
    if (tickMs <= 0) return;
    const timer = setInterval(() => setNow(clock()), tickMs);
    return () => clearInterval(timer);
  }, [clock, tickMs]);
  return now;
}
