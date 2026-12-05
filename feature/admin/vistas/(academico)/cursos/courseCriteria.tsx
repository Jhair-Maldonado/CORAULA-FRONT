'use client';
import { useEffect, useRef, useState } from 'react';
import { evaluationService, evaluationErrorMessage, criterionSaveError } from '@/services/admin/evaluationService';
import { isPositiveInteger } from '@/lib/evaluationPreparation';
import { nextIdempotencyKey, type CriterionKeyState } from '@/lib/criterionIdempotency';
import CriterionFormPanel, { type CriterionForm, type CriterionFeedback } from './criterionFormPanel';
import type { EvaluationConfiguration, UpdateEvaluationCriterionInput } from '@/types/evaluationApi';

const button = 'min-h-10 px-4 py-2 rounded-xl text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50';
const RECALC_NOTE = 'Los promedios del curso se recalculan en segundo plano; pueden tardar unos minutos en reflejar el cambio.';
const SAVED_NOTICE = `Configuración del criterio guardada. ${RECALC_NOTE}`;

export default function CourseCriteria({ courseId }: { courseId: string }) {
  const [period, setPeriod] = useState('');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; response?: EvaluationConfiguration; error?: string } | null>(null);
  const [form, setForm] = useState<CriterionForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<CriterionFeedback | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);
  const keyRef = useRef<CriterionKeyState | null>(null);
  const periodId = Number(period);
  const valid = Number.isSafeInteger(periodId) && periodId > 0;
  const key = JSON.stringify([courseId, periodId, revision]);
  const loading = valid && result?.key !== key;
  const response = !loading && result?.key === key ? result.response : undefined;
  const existing = response?.criteria ?? [];
  const nextOrder = existing.reduce((max, c) => Math.max(max, c.order), 0) + 1;
  // Tras recargar, el alta abierta toma el nuevo orden libre salvo que el usuario ya lo haya escrito.
  const shown = form && response && !form.original && !form.orderEdited ? { ...form.values, order: nextOrder } : form?.values;
  useEffect(() => {
    if (!valid) return;
    let current = true;
    evaluationService.getCriteria(courseId, periodId).then(response => {
      if (current) setResult({ key, response });
    }).catch(error => { if (current) setResult({ key, error: evaluationErrorMessage(error) }); });
    return () => { current = false; };
  }, [courseId, periodId, valid, key]);

  async function save() {
    if (!form || lock.current || !response) return;
    const { original, active } = form;
    const values = shown ?? form.values;
    const name = values.name.trim();
    const fail = (text: string) => setFeedback({ kind: 'validation', text });
    if (!name || name.length > 255) { fail('El nombre debe tener entre 1 y 255 caracteres.'); return; }
    if (!isPositiveInteger(values.order)) { fail('El orden debe ser un entero positivo.'); return; }
    if (existing.some(c => c.id !== original?.id && c.order === values.order)) { fail('El orden ya existe en este curso y periodo, incluso si el criterio está inactivo.'); return; }
    if (active && values.type === 'PARTICIPACION_ACADEMICA' && existing.some(c => c.id !== original?.id && c.active && c.type === 'PARTICIPACION_ACADEMICA')) {
      fail('Solo puede existir un criterio PA activo en este curso y periodo.'); return;
    }
    const description = values.description?.trim() || null;
    const patch: UpdateEvaluationCriterionInput = {};
    if (original) {
      if (name !== original.name) patch.name = name;
      if (description !== original.description) patch.description = description;
      if (values.order !== original.order) patch.order = values.order;
      if (active !== original.active) patch.active = active;
      if (Object.keys(patch).length === 0) { setForm(null); return; }
    }
    lock.current = true;
    setBusy(true); setFeedback(null); setNameError(null); setNotice(null);
    try {
      if (original) await evaluationService.updateCriterion(original.id, patch);
      else {
        // La clave se reutiliza solo si el cuerpo no cambió: así un reintento tras un timeout no duplica el criterio.
        const payload = { ...values, name, description };
        keyRef.current = nextIdempotencyKey(keyRef.current, payload);
        await evaluationService.createCriterion(courseId, payload, keyRef.current.key);
      }
      keyRef.current = null;
      setForm(null); setRevision(n => n + 1); setNotice(SAVED_NOTICE);
    } catch (error) {
      const saveError = criterionSaveError(error, original ? 'update' : 'create');
      // Con resultado incierto la clave se conserva; con una respuesta definitiva se descarta.
      if (saveError.kind !== 'uncertain') keyRef.current = null;
      if (saveError.kind === 'nameDuplicate') setNameError(saveError.text); else setFeedback(saveError);
    }
    finally { lock.current = false; setBusy(false); }
  }

  function refreshList() { setFeedback(null); setRevision(n => n + 1); }

  return <section className="bg-white rounded-2xl border border-line p-6 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
      <div><h2 className="text-xs font-bold uppercase tracking-wider">Criterios de evaluación</h2>
      <p className="mt-1 text-xs font-normal text-muted">{RECALC_NOTE}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={!valid || busy || loading} className={`${button} bg-white border border-line hover:bg-neutral`} onClick={() => setRevision(n => n + 1)}>Actualizar</button>
      <button type="button" disabled={!response || busy || !!form} className={`${button} bg-accent text-white hover:bg-accent/90`} onClick={() => {
        setFeedback(null); setNameError(null); setNotice(null); keyRef.current = null;
        setForm({ values: { academicPeriodId: periodId, name: '', description: null, order: nextOrder, type: 'MANUAL' }, active: true, orderEdited: false });
      }}>Crear criterio</button></div>
    </div>
    <label className="block text-xs font-bold text-muted my-4">ID del periodo académico
      <input type="number" min="1" step="1" value={period} disabled={busy} onChange={e => { setPeriod(e.target.value); setForm(null); setFeedback(null); setNameError(null); setNotice(null); keyRef.current = null; }} className="block mt-2 w-full sm:w-56 p-3 bg-neutral/40 border border-line rounded-xl text-ink focus-visible:outline-accent" />
    </label>
    {!valid ? <p className="text-xs text-muted">Ingresa el ID del periodo académico para consultar su configuración.</p>
      : loading ? <p role="status" className="text-xs text-muted">Cargando criterios...</p>
      : result?.error ? <div role="alert" className="text-xs text-rose-700"><p>{result.error}</p><button onClick={() => setRevision(n => n + 1)} className="mt-3 min-h-10 px-4 py-2 bg-accent text-white rounded-xl font-bold">Reintentar</button></div>
      : response && <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead className="bg-neutral/40 text-muted"><tr>{['Nombre', 'Orden', 'Tipo', 'Activo', 'Acciones'].map(title => <th scope="col" key={title} className="p-3 border-b border-line">{title}</th>)}</tr></thead><tbody>
        {response.criteria.map(criterion => <tr key={criterion.id} className="border-b border-line"><td className="p-3 font-bold">{criterion.name}</td><td className="p-3">{criterion.order}</td><td className="p-3">{criterion.type === 'MANUAL' ? 'MANUAL' : 'PARTICIPACIÓN ACADÉMICA (AUTOMÁTICO)'}</td><td className="p-3">{criterion.active ? 'Sí' : 'No'}</td><td className="p-3"><button type="button" disabled={busy || !!form} aria-label={`Editar ${criterion.name}`} className={`${button} bg-white border border-line hover:bg-neutral`} onClick={() => {
          setFeedback(null); setNameError(null); setNotice(null);
          setForm({ original: criterion, values: { academicPeriodId: criterion.academicPeriodId, name: criterion.name, description: criterion.description, order: criterion.order, type: criterion.type }, active: criterion.active, orderEdited: true });
        }}>Editar</button></td></tr>)}
        {response.criteria.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No hay criterios configurados para este periodo.</td></tr>}
      </tbody></table></div>}
    {notice && <p role="status" className="mt-4 text-xs text-emerald-700">{notice}</p>}
    {form && shown && <CriterionFormPanel form={form} values={shown} busy={busy} canSubmit={!loading && !!response} feedback={feedback} nameError={nameError}
      onChange={next => { if (next.values.name !== form.values.name) setNameError(null); setForm(next); }} onSubmit={() => { void save(); }}
      onCancel={() => { setForm(null); setFeedback(null); setNameError(null); keyRef.current = null; }} onRefresh={refreshList} />}
  </section>;
}
