'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { GraduationScrollIcon } from 'hugeicons-react';
import { graduationNotEndedMessage, type GraduationPreviewView, type GraduationResultView, type GraduationRowView } from '@/adapters/studentGraduationAdapter';
import { useCan } from '@/hooks/useCan';
import { useEnrollmentCompletion, type CompletionTarget } from '@/hooks/useEnrollmentCompletion';
import { useStudentGraduation } from '@/hooks/useStudentGraduation';
import { Failure, SectionBadge, SectionEmpty, SectionLoading, destructiveButtonClass, primaryButtonClass, secondaryButtonClass } from '../../secciones/sectionUi';
import CompletionConfirmDialog from './CompletionConfirmDialog';
import CompletionStatus from './CompletionStatus';
import ExcludedStudents from './ExcludedStudents';
import GraduationConfirmDialog from './GraduationConfirmDialog';

const PERIODS_HREF = '/administrador/periodos';
const shell = 'w-full min-h-full bg-canvas p-6 md:p-8 font-sans flex flex-col gap-6';
const toTarget = (row: GraduationRowView): CompletionTarget => ({ enrollmentId: row.enrollmentId, studentId: row.studentId, name: row.name });

type FinalizeDialog = { kind: 'one'; row: GraduationRowView } | { kind: 'all' };

/** Egreso de 5.º de secundaria de un periodo (FRONT #202; PR BACK #185, issue #145). Solo ADMINISTRADOR (`student.graduate`). */
export default function VistaEgreso({ periodId }: { periodId: number }) {
  const canGraduate = useCan('student.graduate');
  if (!canGraduate) {
    return <div className={shell}>
      <p role="alert" className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">No tienes acceso al egreso de alumnos.</p>
      <div><Link href={PERIODS_HREF} className={secondaryButtonClass}>Volver a periodos</Link></div>
    </div>;
  }
  return <GraduationPage key={periodId} periodId={periodId} />;
}

function GraduationPage({ periodId }: { periodId: number }) {
  const graduation = useStudentGraduation(periodId);
  const completion = useEnrollmentCompletion();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finalize, setFinalize] = useState<FinalizeDialog | null>(null);
  const { phase, view, period, loadError, result, notice, ambiguousMessage } = graduation;
  const confirming = phase === 'confirming';
  // Mientras se finaliza (o se egresa) la otra acción no se puede iniciar.
  const completionDisabled = completion.busy || phase !== 'ready';

  // Bloqueo síncrono: un doble clic en «Sí, finalizar» no lanza ni recarga dos veces.
  const finalizing = useRef(false);
  async function runFinalize(dialog: FinalizeDialog, rows: readonly GraduationRowView[]) {
    if (finalizing.current) return;
    finalizing.current = true;
    setFinalize(null);
    try {
      const ran = dialog.kind === 'one' ? await completion.completeOne(toTarget(dialog.row)) : await completion.completeAll(rows.map(toTarget));
      // El estado pudo cambiar (también si falló): se pide una nueva vista previa, solo si la finalización se ejecutó.
      if (ran) graduation.reload();
    } finally {
      finalizing.current = false;
    }
  }

  async function runConfirm() {
    await graduation.confirm();
    setConfirmOpen(false);
  }

  return <div className={shell}>
    <header className="bg-white rounded-2xl border border-line p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-ink flex items-center gap-3"><GraduationScrollIcon className="text-accent" aria-hidden="true" />Egreso de 5.º de secundaria</h1>
        <p className="text-xs text-muted mt-2">{period ? `${period.name}. ` : ''}Se egresa a todos los alumnos de la vista previa a la vez.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={PERIODS_HREF} className={secondaryButtonClass}>Volver a periodos</Link>
        {phase === 'ready' && <button type="button" disabled={completion.busy} onClick={graduation.reload} className={secondaryButtonClass}>Actualizar</button>}
      </div>
    </header>
    {notice && (notice.tone === 'error' ? <Failure message={notice.text} /> : <p role="status" className="text-xs text-emerald-700">{notice.text}</p>)}
    <CompletionStatus single={completion.single} batch={completion.batch} busy={completion.busy} onDismiss={completion.dismiss} />
    {phase === 'loading' && <SectionLoading>Cargando la vista previa del egreso...</SectionLoading>}
    {phase === 'done' && result && <Done result={result} />}
    {phase === 'ambiguous' && <div className="flex flex-col gap-3">
      <Failure message={ambiguousMessage ?? ''} />
      <div><button type="button" onClick={graduation.verify} className={primaryButtonClass}>Verificar estado</button></div>
    </div>}
    {(phase === 'ready' || confirming) && loadError && <LoadFailure failure={loadError.failure} message={loadError.message} onRetry={graduation.reload} />}
    {(phase === 'ready' || confirming) && !loadError && view && <Ready view={view} endDate={period?.endDate ?? null} confirmDisabled={completion.busy || confirming} onConfirm={() => setConfirmOpen(true)}
      canComplete={completion.canComplete} completionDisabled={completionDisabled}
      onFinalizeOne={row => setFinalize({ kind: 'one', row })} onFinalizeAll={() => setFinalize({ kind: 'all' })} />}
    {confirmOpen && view && !completion.busy && <GraduationConfirmDialog studentCount={view.studentCount} countLabel={view.countLabel} busy={confirming}
      onCancel={() => setConfirmOpen(false)} onConfirm={() => { void runConfirm(); }} />}
    {finalize && view && completion.canComplete && <CompletionConfirmDialog
      title={finalize.kind === 'one' ? 'Finalizar matrícula' : 'Finalizar matrículas pendientes'}
      confirmLabel={finalize.kind === 'one' ? 'Sí, finalizar' : `Sí, finalizar ${view.pendingCompletion.length}`}
      onCancel={() => setFinalize(null)} onConfirm={() => { void runFinalize(finalize, view.pendingCompletion); }}>
      {finalize.kind === 'one'
        ? <p className="text-sm">¿Finalizar la matrícula de <strong className="break-words">{finalize.row.name}</strong>? Pasará de Activa a Finalizada y podrá egresar si cumple las demás condiciones.</p>
        : <p className="text-sm">¿Finalizar las {view.pendingCompletion.length} matrículas pendientes? Se finalizan una por una y el proceso se detiene en el primer fallo.</p>}
    </CompletionConfirmDialog>}
  </div>;
}

function LoadFailure({ failure, message, onRetry }: { failure: string; message: string; onRetry: () => void }) {
  if (failure === 'PERIOD_NOT_FOUND') return <div className="flex flex-col gap-3"><Failure message={message} /><div><Link href={PERIODS_HREF} className={secondaryButtonClass}>Volver a periodos</Link></div></div>;
  if (failure === 'FORBIDDEN' || failure === 'UNAUTHORIZED') return <Failure message={message} />;
  return <Failure message={message} retry={onRetry} />;
}

function Ready({ view, endDate, confirmDisabled, onConfirm, canComplete, completionDisabled, onFinalizeOne, onFinalizeAll }: {
  view: GraduationPreviewView; endDate: string | null; confirmDisabled: boolean; onConfirm: () => void; canComplete: boolean; completionDisabled: boolean;
  onFinalizeOne: (row: GraduationRowView) => void; onFinalizeAll: () => void;
}) {
  const notEnded = !view.canConfirm && <p role="status" className="p-4 rounded-xl border border-line bg-white text-xs text-muted">{graduationNotEndedMessage(endDate)}</p>;
  if (view.isEmpty) {
    return <>
      {notEnded}
      <SectionEmpty title="No hay alumnos de 5.º de secundaria para egresar en este periodo">Cuando haya matrículas de 5.º de secundaria en el periodo aparecerán aquí.</SectionEmpty>
      {view.otherGradesLabel && <p className="text-xs text-muted">{view.otherGradesLabel}</p>}
    </>;
  }
  return <>
    {notEnded}
    <section aria-labelledby="graduation-candidates" className="bg-white rounded-2xl border border-line shadow-sm overflow-hidden">
      <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
        <h2 id="graduation-candidates" className="text-sm font-bold text-ink">Se egresarán {view.candidates.length > 0 ? `(${view.countLabel})` : '(ninguno)'}</h2>
        {view.canConfirm && view.studentCount > 0 && <button type="button" disabled={confirmDisabled} onClick={onConfirm} className={destructiveButtonClass}>Confirmar egreso...</button>}
      </div>
      {view.candidates.length === 0 ? <p className="p-6 text-xs text-muted text-center">No hay alumnos listos para egresar. Revisa los motivos de abajo.</p>
        : <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <caption className="sr-only">Alumnos que se egresarán</caption>
          <thead className="bg-neutral/40 text-muted uppercase text-[10px] tracking-wider"><tr>{['Alumno', 'Sección', 'Estado'].map(title => <th scope="col" key={title} className="p-4 border-b border-line">{title}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {view.candidates.map(row => <tr key={row.enrollmentId}>
              <th scope="row" className="p-4 font-bold text-ink break-words">{row.name}</th>
              <td className="p-4 whitespace-nowrap">{row.sectionLabel}</td>
              <td className="p-4"><SectionBadge positive>Se egresará</SectionBadge></td>
            </tr>)}
          </tbody>
        </table></div>}
    </section>
    {(view.excluded.length > 0 || view.otherGradesLabel) && <ExcludedStudents rows={view.excluded} pending={view.pendingCompletion} otherGradesLabel={view.otherGradesLabel}
      canComplete={canComplete} disabled={completionDisabled} onFinalizeOne={onFinalizeOne} onFinalizeAll={onFinalizeAll} />}
  </>;
}

function Done({ result }: { result: GraduationResultView }) {
  return <section aria-labelledby="graduation-done" className="bg-white rounded-2xl border border-line shadow-sm p-6 flex flex-col gap-4">
    <h2 id="graduation-done" className="text-sm font-bold text-ink">Egreso completado</h2>
    <p role="status" className="text-xs text-emerald-700">{result.summary}</p>
    <ul className="flex flex-col gap-2 text-xs">
      {result.rows.map(row => <li key={row.key} className="flex flex-wrap gap-x-2">
        <span className="font-bold text-ink break-words">{row.name}:</span>
        <span className={row.tone === 'success' ? 'text-emerald-700' : row.tone === 'warning' ? 'text-rose-700' : 'text-muted'}>{row.text}</span>
      </li>)}
    </ul>
    <div><Link href={PERIODS_HREF} className={secondaryButtonClass}>Volver a periodos</Link></div>
  </section>;
}
