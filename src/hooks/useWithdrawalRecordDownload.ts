'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBlob } from '@/lib/downloadBlob';
import { withdrawalRecordErrorMessage, withdrawalRecordService } from '@/services/admin/withdrawalRecordService';
import { useCan } from './useCan';

/**
 * Descarga del expediente PDF de retiro o traslado de las matrículas de un alumno (FRONT #203).
 *
 * - Sin el permiso `enrollment.withdrawalRecord` no hace nada (el backend vuelve a decidir con 403).
 * - Una referencia síncrona impide el doble clic: cada descarga se audita en el backend, así que nunca se repite sola.
 * - El estado de carga y el error pertenecen a cada matrícula (`enrollmentId`).
 * - Al desmontar se cancela la petición en curso; un abort no muestra error ni descarga nada.
 */
export function useWithdrawalRecordDownload(studentId: number) {
  const allowed = useCan('enrollment.withdrawalRecord');
  const busyRef = useRef(false);
  const scopeRef = useRef<AbortController | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [failure, setFailure] = useState<{ enrollmentId: number; message: string } | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    scopeRef.current = abort;
    return () => abort.abort();
  }, []);

  const download = useCallback(async (enrollmentId: number) => {
    const scope = scopeRef.current;
    if (!allowed || !scope || busyRef.current) return;
    busyRef.current = true;
    setDownloadingId(enrollmentId);
    setFailure(null);
    try {
      const pdf = await withdrawalRecordService.download(studentId, enrollmentId, { signal: scope.signal });
      if (scope.signal.aborted) return;
      downloadBlob(pdf.blob, pdf.fileName);
    } catch (error) {
      if (scope.signal.aborted) return;
      setFailure({ enrollmentId, message: withdrawalRecordErrorMessage(error) });
    } finally {
      busyRef.current = false;
      if (!scope.signal.aborted) setDownloadingId(null);
    }
  }, [allowed, studentId]);

  return {
    /** Dispara la descarga de una matrícula; se ignora si ya hay una en curso o falta el permiso. */
    download,
    isDownloading: (enrollmentId: number) => downloadingId === enrollmentId,
    /** Algún expediente se está generando: las demás matrículas esperan. */
    busy: downloadingId !== null,
    errorOf: (enrollmentId: number): string | null => (failure?.enrollmentId === enrollmentId ? failure.message : null),
    allowed,
  };
}
