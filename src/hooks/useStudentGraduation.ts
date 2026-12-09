'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { adaptGraduationPreview, adaptGraduationResult, type GraduationPreviewView, type GraduationResultView } from '@/adapters/studentGraduationAdapter';
import { useCan } from '@/hooks/useCan';
import { academicPeriodsService } from '@/services/admin/academicPeriodsService';
import {
  studentGraduationFailure, studentGraduationFailureMessage, type StudentGraduationFailure,
} from '@/services/admin/studentGraduationErrors';
import { GraduationContractError, studentGraduationService } from '@/services/admin/studentGraduationService';

/** `loading` → `ready` → `confirming` → `done`; `ambiguous` cuando no se sabe si el egreso se aplicó. */
export type GraduationPhase = 'loading' | 'ready' | 'confirming' | 'done' | 'ambiguous';

/** Datos del periodo que la pantalla puede mostrar; opcionales porque su lectura es de cortesía. */
export interface GraduationPeriodInfo { name: string; endDate: string }

type Load = {
  revision: number;
  view?: GraduationPreviewView;
  /** Fallo de la carga: `notFound` y `forbidden` tienen pantalla propia. */
  error?: { failure: StudentGraduationFailure; message: string };
};
type Operation = { kind: 'confirming' } | { kind: 'done'; result: GraduationResultView } | { kind: 'ambiguous'; message: string };

export interface GraduationNotice { tone: 'info' | 'error'; text: string }

/**
 * Vista previa y confirmación del egreso de un periodo (FRONT #202, PR BACK #185, issue #145).
 *
 * - Sin el permiso `student.graduate` no se hace ninguna petición.
 * - La vista previa se pide al entrar y con `reload`; cada petición cancela la anterior (AbortController).
 * - `confirm` envía exactamente las matrículas de los candidatos mostrados y se bloquea de forma síncrona (`useRef`):
 *   un doble clic no produce un segundo POST.
 * - DECISION(#202): una respuesta desconocida (red, 5xx o ilegible) no se reintenta: pasa a `ambiguous` y solo se puede
 *   «verificar» repitiendo la vista previa. Si la lista cambió (409/400/404 de matrícula) se descarta y se pide una nueva, sin reenviar.
 *
 * @param periodId id del periodo académico (entero positivo).
 */
export function useStudentGraduation(periodId: number) {
  const canGraduate = useCan('student.graduate');
  const [revision, setRevision] = useState(0);
  const [load, setLoad] = useState<Load>();
  const [operation, setOperation] = useState<Operation | null>(null);
  const [notice, setNotice] = useState<GraduationNotice | null>(null);
  const [period, setPeriod] = useState<GraduationPeriodInfo | null>(null);
  const lock = useRef(false);
  // `verify` anuncia el estado verificado solo cuando la nueva vista previa carga bien.
  const verifying = useRef(false);
  const mounted = useRef(true);
  const loading = load?.revision !== revision;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!canGraduate) return;
    // La fecha final del periodo es de cortesía y va aparte: la vista previa no la espera y, si falla, el aviso no lleva fecha.
    let current = true;
    academicPeriodsService.getById(periodId).then(p => { if (current) setPeriod({ name: p.name, endDate: p.endDate }); }, () => { if (current) setPeriod(null); });
    return () => { current = false; };
  }, [canGraduate, periodId]);
  useEffect(() => {
    if (!canGraduate) return;
    const abort = new AbortController();
    studentGraduationService.preview(periodId, abort.signal)
      .then(preview => {
        if (abort.signal.aborted) return;
        setLoad({ revision, view: adaptGraduationPreview(preview) });
        if (verifying.current) { verifying.current = false; setNotice({ tone: 'info', text: 'Se verificó el estado actual con una nueva vista previa.' }); }
      })
      .catch(error => {
        if (abort.signal.aborted) return;
        verifying.current = false;
        const failure = error instanceof GraduationContractError ? 'OTHER' : studentGraduationFailure(error);
        setLoad({ revision, error: { failure, message: studentGraduationFailureMessage(failure === 'UNCERTAIN' ? 'OTHER' : failure) } });
      });
    return () => abort.abort();
  }, [canGraduate, periodId, revision]);

  /** Pide de nuevo la vista previa (solo lectura). Con un egreso en curso no hace nada. */
  const reload = useCallback(() => {
    if (lock.current) return;
    setNotice(null);
    setOperation(null);
    setRevision(n => n + 1);
  }, []);

  /** Sale de `ambiguous`: repite solo la vista previa para ver qué quedó aplicado. */
  const verify = useCallback(() => {
    if (lock.current) return;
    setNotice(null);
    verifying.current = true;
    setOperation(null);
    setRevision(n => n + 1);
  }, []);

  const view = !loading ? load?.view : undefined;
  const phase: GraduationPhase = operation?.kind ?? (loading ? 'loading' : 'ready');

  /** Confirma el egreso del lote mostrado. Resuelve cuando termina; el resultado queda en `result`, `notice` o `phase`. */
  const confirm = useCallback(async (): Promise<void> => {
    const current = load;
    if (lock.current || !canGraduate || operation || loading || !current?.view || !current.view.canConfirm || current.view.enrollmentIds.length === 0) return;
    const sent = current.view;
    lock.current = true;
    setNotice(null);
    setOperation({ kind: 'confirming' });
    try {
      const response = await studentGraduationService.confirm(periodId, sent.enrollmentIds);
      if (mounted.current) setOperation({ kind: 'done', result: adaptGraduationResult(response, sent) });
    } catch (error) {
      if (!mounted.current) return;
      // Una respuesta que no cuadra con lo enviado también deja el resultado en duda.
      const failure = error instanceof GraduationContractError ? 'UNCERTAIN' : studentGraduationFailure(error);
      if (failure === 'UNCERTAIN') {
        setOperation({
          kind: 'ambiguous',
          message: error instanceof GraduationContractError
            ? 'La respuesta del servidor no coincide con lo enviado. Actualiza para verificar el estado antes de continuar.'
            : studentGraduationFailureMessage('UNCERTAIN'),
        });
      } else if (failure === 'PERIOD_NOT_FOUND') {
        setOperation(null);
        setLoad({ revision, error: { failure, message: studentGraduationFailureMessage(failure) } });
      } else {
        setOperation(null);
        setNotice({ tone: 'error', text: studentGraduationFailureMessage(failure) });
        // La lista ya no vale (o el periodo aún no termina): se descarta y se pide una nueva, sin reenviar la confirmación.
        if (failure === 'LIST_CHANGED' || failure === 'PERIOD_NOT_ENDED') setRevision(n => n + 1);
      }
    } finally {
      lock.current = false;
    }
  }, [canGraduate, load, loading, operation, periodId, revision]);

  return {
    canGraduate,
    phase,
    loading,
    view,
    period,
    loadError: !loading ? load?.error ?? null : null,
    result: operation?.kind === 'done' ? operation.result : null,
    ambiguousMessage: operation?.kind === 'ambiguous' ? operation.message : null,
    notice,
    reload,
    verify,
    confirm,
  };
}
