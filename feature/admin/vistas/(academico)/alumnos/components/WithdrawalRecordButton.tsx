'use client';

import { useWithdrawalRecordDownload } from '@/hooks/useWithdrawalRecordDownload';
import { Failure, secondaryButtonClass } from '../../secciones/sectionUi';

/**
 * Botón para descargar el expediente PDF de retiro o traslado de UNA matrícula retirada (FRONT #203).
 * Presentacional: la matrícula la decide quien lo monta (la ficha, a partir del historial de matrículas); aquí solo se
 * pide el PDF. Visible solo con el permiso `enrollment.withdrawalRecord` (ADMINISTRADOR).
 * `label` es un texto ya traducido que identifica la matrícula (por ejemplo «Año escolar 2026, 5.° A»): se anuncia a los
 * lectores de pantalla y no cambia el texto del botón.
 * DECISION(#203): cada instancia usa su propio hook, así que el doble clic se frena por botón (cada descarga se audita en el backend).
 */
export default function WithdrawalRecordButton({ studentId, enrollmentId, label }: { studentId: number; enrollmentId: number; label?: string }) {
  const { download, isDownloading, errorOf, allowed } = useWithdrawalRecordDownload(studentId);
  if (!allowed) return null;
  const busy = isDownloading(enrollmentId);
  const error = errorOf(enrollmentId);
  const descriptionId = label ? `withdrawal-record-${enrollmentId}` : undefined;
  return <div className="flex flex-col gap-3">
    <button type="button" className={secondaryButtonClass} disabled={busy} aria-busy={busy} aria-describedby={descriptionId} onClick={() => { void download(enrollmentId); }}>
      {busy ? 'Generando expediente…' : 'Descargar expediente de retiro'}
    </button>
    {label && <span id={descriptionId} className="sr-only">{label}</span>}
    {error && <Failure message={error} retry={() => { void download(enrollmentId); }} />}
  </div>;
}
