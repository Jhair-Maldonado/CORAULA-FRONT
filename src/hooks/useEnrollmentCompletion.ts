'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCan } from '@/hooks/useCan';
import { enrollmentCompleteErrorMessage, enrollmentsService } from '@/services/admin/enrollmentsService';

/** Matrícula a finalizar: los ids solo viajan en la petición, nunca se muestran. */
export interface CompletionTarget { enrollmentId: number; studentId: number; name: string }

export type CompletionItemStatus = 'pending' | 'running' | 'done' | 'failed' | 'notAttempted';

export interface CompletionItem { enrollmentId: number; name: string; status: CompletionItemStatus; message: string | null }

export interface CompletionBatch {
  items: CompletionItem[];
  /** Posición (desde 1) de la matrícula en curso; null cuando terminó. */
  current: number | null;
  total: number;
  finished: boolean;
}

export interface CompletionSingle { status: 'running' | 'done' | 'failed'; name: string; message: string | null }

/**
 * Finalización de matrículas ACTIVAS desde la pantalla de egreso (FRONT #202; `PATCH .../complete`, solo ADMINISTRADOR).
 *
 * - DECISION(#202): el lote es SECUENCIAL (una llamada empieza cuando la anterior terminó) y se DETIENE en el primer fallo;
 *   las restantes quedan como «no intentadas». Así un error del servidor no se multiplica ni deja un estado mezclado difícil de explicar.
 * - Una sola finalización a la vez (bloqueo síncrono con `useRef`); si el componente se desmonta no se lanza ninguna llamada más.
 * - Los métodos resuelven cuando terminan con `true` si la finalización se ejecutó (y `false` si se ignoró por bloqueo o falta de permiso), para que quien los llama recargue la vista previa solo entonces.
 * - Sin el permiso `enrollment.complete` no hace nada.
 */
export function useEnrollmentCompletion() {
  const canComplete = useCan('enrollment.complete');
  const [busy, setBusy] = useState(false);
  const [single, setSingle] = useState<CompletionSingle | null>(null);
  const [batch, setBatch] = useState<CompletionBatch | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  /** Finaliza una matrícula. Si falla deja el motivo en `single`; la vista previa se recarga igualmente (pudo cambiar). */
  const completeOne = useCallback(async (target: CompletionTarget): Promise<boolean> => {
    if (lock.current || !canComplete) return false;
    lock.current = true;
    setBusy(true);
    setBatch(null);
    setSingle({ status: 'running', name: target.name, message: null });
    try {
      await enrollmentsService.complete(target.studentId, target.enrollmentId);
      if (mounted.current) setSingle({ status: 'done', name: target.name, message: null });
    } catch (error) {
      if (mounted.current) setSingle({ status: 'failed', name: target.name, message: enrollmentCompleteErrorMessage(error) });
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
    return true;
  }, [canComplete]);

  /** Finaliza varias matrículas, de una en una, deteniéndose en el primer fallo. */
  const completeAll = useCallback(async (targets: readonly CompletionTarget[]): Promise<boolean> => {
    if (lock.current || !canComplete || targets.length === 0) return false;
    lock.current = true;
    setBusy(true);
    setSingle(null);
    const items: CompletionItem[] = targets.map(t => ({ enrollmentId: t.enrollmentId, name: t.name, status: 'pending', message: null }));
    const publish = (current: number | null, finished: boolean) => {
      if (mounted.current) setBatch({ items: items.map(item => ({ ...item })), current, total: items.length, finished });
    };
    try {
      for (let index = 0; index < targets.length; index++) {
        if (!mounted.current) return true;
        items[index].status = 'running';
        publish(index + 1, false);
        try {
          await enrollmentsService.complete(targets[index].studentId, targets[index].enrollmentId);
          items[index].status = 'done';
        } catch (error) {
          items[index].status = 'failed';
          items[index].message = enrollmentCompleteErrorMessage(error);
          for (let rest = index + 1; rest < items.length; rest++) items[rest].status = 'notAttempted';
          break;
        }
      }
      publish(null, true);
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
    return true;
  }, [canComplete]);

  const dismiss = useCallback(() => { if (!lock.current) { setSingle(null); setBatch(null); } }, []);

  return { canComplete, busy, single, batch, completeOne, completeAll, dismiss };
}
