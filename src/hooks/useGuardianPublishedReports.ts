'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isCancel } from 'axios';
import { canRetryMessage, hasMultiplePeriods, reportFailureMessage, type ReportEntry } from '@/adapters/guardianHomeAdapter';
import { GUARDIAN_NOT_GUARDIAN } from '@/services/padres/guardianErrors';
import { guardianReportErrorMessage, guardianReportService } from '@/services/padres/guardianReportService';
import type { GuardianBimesterReport, GuardianPublishedBimester } from '@/types/guardianReportApi';

export interface PublishedReportsState {
  /** `loading` cubre la lista de publicados y la carga inicial de las libretas. */
  status: 'loading' | 'error' | 'ready';
  /** Mensaje del error de la lista de publicados (status `error`). */
  error: string | null;
  /** false con 403: reintentar no cambia nada. */
  retryable: boolean;
  /** Bimestres publicados, del más reciente al más antiguo. */
  published: GuardianPublishedBimester[];
  /** Una entrada por bimestre publicado, en el mismo orden. */
  entries: ReportEntry[];
  /** Vuelve a pedir la lista de publicados y todas las libretas. */
  reload: () => void;
  /** Vuelve a pedir solo la libreta de ese bimestre. */
  retryReport: (bimesterId: number) => void;
}

type Snapshot =
  | { key: string; phase: 'error'; message: string; retryable: boolean }
  | { key: string; phase: 'ready'; settled: boolean; published: GuardianPublishedBimester[]; entries: ReportEntry[] };

/** Error de una libreta: con 403, el mensaje de permisos; en otro caso, «No se pudo cargar la libreta del Bimestre N.». */
function failedEntry(bimester: GuardianPublishedBimester, cause: unknown, multiPeriod: boolean): ReportEntry {
  const read = guardianReportErrorMessage(cause, 'report');
  const message = read === GUARDIAN_NOT_GUARDIAN ? read : reportFailureMessage(bimester, multiPeriod);
  return { bimester, status: 'error', message, retryable: canRetryMessage(message) };
}

function settledEntry(bimester: GuardianPublishedBimester, result: PromiseSettledResult<GuardianBimesterReport>, multiPeriod: boolean): ReportEntry {
  return result.status === 'fulfilled' ? { bimester, status: 'ok', report: result.value } : failedEntry(bimester, result.reason, multiPeriod);
}

/**
 * Libretas publicadas del hijo (FRONT #214): `published` y, por cada bimestre, `report`, en paralelo
 * (`Promise.allSettled`). Se piden una sola vez por hijo seleccionado y se conservan en memoria mientras no cambie
 * (cambiar de pestaña no vuelve a pedir). Cambiar de hijo, recargar o desmontar cancela lo pendiente con un
 * `AbortController`. El error de una libreta no afecta a las demás; `retryReport` repite solo esa.
 *
 * @param studentId hijo activo, o null si no hay (no se hace ninguna petición).
 */
export function useGuardianPublishedReports(studentId: string | null): PublishedReportsState {
  const [reloads, setReloads] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const key = studentId ? `${studentId}|${reloads}` : null;

  useEffect(() => {
    if (!key || !studentId) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    void (async () => {
      let published: GuardianPublishedBimester[];
      try {
        published = await guardianReportService.published(studentId, signal);
      } catch (cause) {
        if (signal.aborted || isCancel(cause)) return;
        const message = guardianReportErrorMessage(cause, 'published');
        setSnapshot({ key, phase: 'error', message, retryable: canRetryMessage(message) });
        return;
      }
      if (signal.aborted) return;
      setSnapshot({ key, phase: 'ready', settled: published.length === 0, published, entries: published.map(bimester => ({ bimester, status: 'loading' })) });
      if (published.length === 0) return;
      const results = await Promise.allSettled(published.map(bimester => guardianReportService.report(studentId, bimester.bimesterId, signal)));
      if (signal.aborted) return;
      setSnapshot(prev => (prev?.key === key && prev.phase === 'ready'
        ? { ...prev, settled: true, entries: published.map((bimester, index) => settledEntry(bimester, results[index], hasMultiplePeriods(published))) }
        : prev));
    })();
    return () => {
      controller.abort();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [key, studentId]);

  const reload = useCallback(() => setReloads(n => n + 1), []);

  const replaceEntry = useCallback((current: string, bimesterId: number, entry: (bimester: GuardianPublishedBimester, multiPeriod: boolean) => ReportEntry) => {
    setSnapshot(prev => (prev?.key === current && prev.phase === 'ready'
      ? { ...prev, entries: prev.entries.map(item => (item.bimester.bimesterId === bimesterId ? entry(item.bimester, hasMultiplePeriods(prev.published)) : item)) }
      : prev));
  }, []);

  const retryReport = useCallback((bimesterId: number) => {
    const controller = controllerRef.current;
    if (!studentId || !key || !controller || controller.signal.aborted) return;
    replaceEntry(key, bimesterId, bimester => ({ bimester, status: 'loading' }));
    guardianReportService.report(studentId, bimesterId, controller.signal).then(
      report => { if (!controller.signal.aborted) replaceEntry(key, bimesterId, bimester => ({ bimester, status: 'ok', report })); },
      cause => { if (!controller.signal.aborted && !isCancel(cause)) replaceEntry(key, bimesterId, (bimester, multiPeriod) => failedEntry(bimester, cause, multiPeriod)); },
    );
  }, [studentId, key, replaceEntry]);

  const current = snapshot && snapshot.key === key ? snapshot : null;
  if (current?.phase === 'error') {
    return { status: 'error', error: current.message, retryable: current.retryable, published: [], entries: [], reload, retryReport };
  }
  if (current?.phase === 'ready') {
    return { status: current.settled ? 'ready' : 'loading', error: null, retryable: true, published: current.published, entries: current.entries, reload, retryReport };
  }
  return { status: 'loading', error: null, retryable: true, published: [], entries: [], reload, retryReport };
}
