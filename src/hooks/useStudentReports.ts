'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bimesterOptions, REPORT_UNAVAILABLE_NOTICE, resolveBimester, type BimesterOption } from '@/adapters/studentReportAdapter';
import { downloadBlob } from '@/lib/downloadBlob';
import { guardianReportFallbackName } from '@/services/padres/guardianReportService';
import { studentPortalService } from '@/services/student/studentPortalService';
import { studentPortalErrorCode, studentReadErrorMessage } from '@/services/student/studentErrors';
import type { StudentBimesterReport } from '@/types/studentPortalApi';
import type { StudentMeResponse } from '@/types/studentProfileApi';
import { useStudentCard, type CardState } from './useStudentCard';

const UNAVAILABLE = Symbol('reportUnavailable');
type ReportLoad = StudentBimesterReport | typeof UNAVAILABLE;

const isUnavailable = (error: unknown): boolean => {
  const code = studentPortalErrorCode(error);
  return code === 'REPORT_NOT_FOUND' || code === 'REPORT_NOT_PUBLISHED';
};

export interface StudentReportsState {
  /** Libretas publicadas como opciones de selector («{bimestre} · {periodo}»). */
  options: BimesterOption[];
  list: CardState<BimesterOption[]>;
  reloadList: () => void;
  /** Bimestre mostrado: el elegido, o el más reciente; `null` sin libretas. */
  selected: number | null;
  select: (bimesterId: number) => void;
  report: CardState<StudentBimesterReport>;
  reloadReport: () => void;
  /** Aviso fijo cuando la libreta o el PDF dejaron de estar publicados. */
  notice: string | null;
  downloading: boolean;
  downloadError: string | null;
  download: (report: StudentBimesterReport) => Promise<void>;
}

/**
 * Libretas publicadas del alumno (`GET /v1/student/bimesters/published`), la libreta del bimestre elegido
 * (`.../{id}/report`) y la descarga de su PDF (`.../{id}/report.pdf`). Solo consulta con el perfil cargado.
 * Ante `REPORT_NOT_FOUND` o `REPORT_NOT_PUBLISHED` (libreta o PDF) muestra el aviso «no disponible» y recarga la lista
 * una sola vez por bimestre; si vuelve a fallar se muestra el error normal. Una descarga en curso se cancela al
 * cambiar de bimestre o al desmontar.
 */
export function useStudentReports(student: StudentMeResponse | null): StudentReportsState {
  const enabled = student !== null;
  const studentId = student?.studentId ?? 0;
  const [chosen, setChosen] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [downloadFailure, setDownloadFailure] = useState<{ key: number; message: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  // Bimestre que ya provocó una recarga por «no disponible»: si vuelve a fallar, se muestra el error sin recargar más.
  const unavailableRef = useRef<number | null>(null);
  const downloadingRef = useRef(false);
  const scopeRef = useRef<{ key: number; signal: AbortSignal } | null>(null);

  const listCard = useStudentCard(enabled, 'published', signal => studentPortalService.publishedBimesters(signal));
  const reloadList = listCard.reload;
  const listState = listCard.state;
  const options = useMemo(() => (listState.status === 'ready' ? bimesterOptions(listState.data) : []), [listState]);
  const list = useMemo<CardState<BimesterOption[]>>(() => (listState.status === 'ready' ? { status: 'ready', data: options } : listState), [listState, options]);
  const selected = listState.status === 'ready' ? resolveBimester(options, chosen) : null;

  /** Libreta o PDF que ya no están publicados: aviso, vuelta al más reciente y una recarga de la lista. */
  const markUnavailable = useCallback((bimesterId: number): boolean => {
    if (unavailableRef.current === bimesterId) return false;
    unavailableRef.current = bimesterId;
    setNotice(REPORT_UNAVAILABLE_NOTICE);
    setChosen(null);
    setGeneration(n => n + 1);
    reloadList();
    return true;
  }, [reloadList]);

  const reportCard = useStudentCard<ReportLoad>(enabled && selected !== null, 'report', async signal => {
    const bimesterId = selected as number;
    try {
      return await studentPortalService.report(bimesterId, studentId, signal);
    } catch (error) {
      if (!signal.aborted && isUnavailable(error) && markUnavailable(bimesterId)) return UNAVAILABLE;
      throw error;
    }
  }, `${selected}|${generation}`);

  const report = useMemo<CardState<StudentBimesterReport>>(() => {
    const state = reportCard.state;
    if (state.status === 'ready') return state.data === UNAVAILABLE ? { status: 'loading' } : { status: 'ready', data: state.data };
    return state;
  }, [reportCard.state]);

  // Una descarga en curso pertenece a su bimestre: al cambiar (o al desmontar) se cancela y se descarta.
  useEffect(() => {
    if (selected === null) return;
    const abort = new AbortController();
    scopeRef.current = { key: selected, signal: abort.signal };
    return () => abort.abort();
  }, [selected]);

  const select = useCallback((bimesterId: number) => {
    setChosen(bimesterId);
    setNotice(null);
    setDownloadFailure(null);
  }, []);

  const download = useCallback(async (current: StudentBimesterReport) => {
    const scope = scopeRef.current;
    if (downloadingRef.current || !scope) return;
    downloadingRef.current = true;
    setDownloading(true);
    setDownloadFailure(null);
    try {
      const pdf = await studentPortalService.reportPdf(current.bimester.id, {
        fallbackName: guardianReportFallbackName(current.student.code, current.bimester.number), signal: scope.signal,
      });
      if (scope.signal.aborted) return;
      downloadBlob(pdf.blob, pdf.fileName);
    } catch (error) {
      if (scope.signal.aborted) return;
      if (!isUnavailable(error) || !markUnavailable(scope.key)) {
        setDownloadFailure({ key: scope.key, message: studentReadErrorMessage(error, 'reportPdf') });
      }
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  }, [markUnavailable]);

  return {
    options, list, reloadList, selected, select, report, reloadReport: reportCard.reload, notice, downloading,
    downloadError: downloadFailure && downloadFailure.key === selected ? downloadFailure.message : null,
    download,
  };
}
