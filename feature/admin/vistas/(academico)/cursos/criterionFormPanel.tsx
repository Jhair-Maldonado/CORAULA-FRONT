'use client';
import type { CriterionSaveErrorKind } from '@/services/admin/evaluationService';
import type { EvaluationCriterion, CreateEvaluationCriterionInput } from '@/types/evaluationApi';

const button = 'min-h-10 px-4 py-2 rounded-xl text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50';
const input = 'block mt-2 w-full p-3 bg-neutral/40 border border-line rounded-xl text-ink focus-visible:outline-accent';

/** Estado del formulario de alta o edición. `orderEdited` evita pisar el orden que el usuario escribió al recalcularlo tras recargar. */
export type CriterionForm = { original?: EvaluationCriterion; values: CreateEvaluationCriterionInput; active: boolean; orderEdited: boolean };
export type CriterionFeedback = { kind: CriterionSaveErrorKind | 'validation'; text: string };

interface Props {
  form: CriterionForm;
  /** Valores a mostrar: el orden puede venir recalculado si el usuario no lo editó. */
  values: CreateEvaluationCriterionInput;
  busy: boolean;
  canSubmit: boolean;
  feedback: CriterionFeedback | null;
  nameError: string | null;
  onChange: (next: CriterionForm) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onRefresh: () => void;
}

/** Formulario de alta y edición de un criterio: campos, aviso de nombre repetido junto al campo y avisos del guardado. */
export default function CriterionFormPanel({ form, values, busy, canSubmit, feedback, nameError, onChange, onSubmit, onCancel, onRefresh }: Props) {
  const set = (patch: Partial<CreateEvaluationCriterionInput>, extra: Partial<CriterionForm> = {}) => onChange({ ...form, ...extra, values: { ...values, ...patch } });
  const needsRefresh = feedback?.kind === 'uncertain' || feedback?.kind === 'reload';
  return <form aria-labelledby="criterion-form-title" className="mt-5 pt-4 border-t border-line flex flex-col gap-4 text-xs font-bold text-muted" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
    <h3 id="criterion-form-title" className="text-sm text-ink">{form.original ? 'Editar criterio' : 'Crear criterio'}</h3>
    <fieldset disabled={busy} className="flex flex-col gap-4">
      <div>
        <label>Nombre<input autoFocus required maxLength={255} value={values.name} aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? 'criterion-name-error' : undefined}
          className={input} onChange={e => { set({ name: e.target.value }); }} /></label>
        {nameError && <p id="criterion-name-error" role="alert" className="mt-1 font-normal text-rose-700">{nameError}</p>}
      </div>
      <label>Descripción<textarea value={values.description ?? ''} className={input} onChange={e => set({ description: e.target.value })} /></label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><label>Orden<input required type="number" min="1" max="2147483647" step="1" value={values.order} className={input} onChange={e => set({ order: Number(e.target.value) }, { orderEdited: true })} /></label>
        <label>Tipo<select disabled={!!form.original} value={values.type} className={input} onChange={e => set({ type: e.target.value as EvaluationCriterion['type'] })}><option value="MANUAL">MANUAL</option><option value="PARTICIPACION_ACADEMICA">PARTICIPACIÓN ACADÉMICA (AUTOMÁTICO)</option></select></label></div>
      {form.original ? <label className="flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={e => onChange({ ...form, values, active: e.target.checked })} />Activo</label> : <p>El criterio se crea activo.</p>}
      <p className="font-normal">El tipo, el curso y el periodo no se pueden cambiar al editar. PA se obtiene de actividades calificadas; no se ingresa manualmente.</p>
    </fieldset>
    {feedback && <div role="alert" className="text-rose-700"><p>{feedback.text}</p>
      {needsRefresh && <button type="button" disabled={busy} className={`mt-2 ${button} bg-white border border-line text-ink hover:bg-neutral`} onClick={onRefresh}>Actualizar lista</button>}</div>}
    <div className="flex gap-3"><button type="submit" disabled={busy || !canSubmit} className={`${button} bg-accent text-white hover:bg-accent/90`}>{busy ? 'Guardando...' : 'Guardar criterio'}</button><button type="button" disabled={busy} className={`${button} bg-white border border-line`} onClick={onCancel}>Cancelar</button></div>
  </form>;
}
