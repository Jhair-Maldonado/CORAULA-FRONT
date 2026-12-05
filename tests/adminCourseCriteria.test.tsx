import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import CourseCriteria from '../feature/admin/vistas/(academico)/cursos/courseCriteria';
import httpClient from '../src/services/httpClient';
import { criterionSaveError } from '../src/services/admin/evaluationService';
import { criterionPayloadFingerprint, nextIdempotencyKey } from '../src/lib/criterionIdempotency';
import type { EvaluationCriterion } from '../src/types/evaluationApi';

// Alta y edición de criterios (FRONT #166): clave de idempotencia, avisos honestos y nombre repetido. Datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const criterion = (id: number, name: string, order: number, over: Partial<EvaluationCriterion> = {}): EvaluationCriterion =>
  ({ id, courseId: 101, academicPeriodId: 1, name, description: null, order, type: 'MANUAL', active: true, ...over });
const config = (criteria: EvaluationCriterion[]) => ({ courseId: 101, academicPeriodId: 1, criteria, activeManualCriteriaCount: criteria.length, hasActiveParticipationCriterion: false });
const failure = (status: number | undefined, code?: string, message = 'detalle del servidor', errorCode = 'ERR_TEST') =>
  new AxiosError('detalle interno', errorCode, undefined, undefined,
    status ? { status, data: { error: 'X', message, ...(code ? { code } : {}) } } as AxiosResponse : undefined);
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });

interface Sent { method: string; url: string; key?: string; body?: Record<string, unknown> }
type Reply = { status?: number; data?: unknown } | Error;
interface Harness { renderer: ReactTestRenderer; sent: Sent[]; posts: () => Sent[]; form: () => ReactTestInstance; field: (label: 'name' | 'order') => ReactTestInstance; submit: () => Promise<void>; click: (label: string) => Promise<void>; text: () => string }

async function mount(options: { lists: EvaluationCriterion[][]; post?: (n: number) => Reply | Promise<Reply>; patch?: () => Reply }, run: (h: Harness) => Promise<void>) {
  const original = httpClient.defaults.adapter;
  const sent: Sent[] = [];
  let getCount = 0;
  let postCount = 0;
  httpClient.defaults.adapter = async (cfg: InternalAxiosRequestConfig) => {
    const method = (cfg.method ?? 'get').toUpperCase();
    sent.push({ method, url: cfg.url ?? '', key: cfg.headers?.get?.('Idempotency-Key') as string | undefined, body: cfg.data ? JSON.parse(cfg.data as string) : undefined });
    let reply: Reply;
    if (method === 'GET') reply = { data: config(options.lists[Math.min(getCount++, options.lists.length - 1)]) };
    else if (method === 'POST') reply = await (options.post ?? (() => ({ status: 201, data: criterion(99, 'Nuevo', 9) })))(++postCount);
    else reply = options.patch?.() ?? { data: criterion(1, 'Editado', 1) };
    if (reply instanceof Error) throw reply;
    return { config: cfg, statusText: 'OK', headers: {}, status: reply.status ?? 200, data: reply.data };
  };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<CourseCriteria courseId="101" />); });
    const periodInput = renderer.root.findAllByType('input').find(i => i.props.type === 'number')!;
    await act(async () => { periodInput.props.onChange({ target: { value: '1' } }); });
    await flush();
    const form = () => renderer.root.findAllByType('form')[0]!;
    const harness: Harness = {
      renderer, sent, posts: () => sent.filter(s => s.method === 'POST'), form,
      field: label => label === 'name' ? form().findAll(n => n.type === 'input' && n.props.maxLength === 255)[0] : form().findAll(n => n.type === 'input' && n.props.type === 'number')[0],
      submit: async () => { await act(async () => { form().props.onSubmit({ preventDefault() {} }); }); await flush(); },
      click: async label => { await act(async () => { renderer.root.findAllByType('button').find(b => text(b).trim() === label || b.props['aria-label'] === label)!.props.onClick(); }); await flush(); },
      text: () => text(renderer.root),
    };
    await run(harness);
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
  }
}

const type = (h: Harness, label: 'name' | 'order', value: string) => act(async () => { h.field(label).props.onChange({ target: { value } }); });
const base = [criterion(1, 'Tarea', 1), criterion(2, 'Examen', 2)];

test('huella y clave: se reutiliza con el mismo cuerpo normalizado y cambia si cambia el cuerpo', () => {
  const input = { academicPeriodId: 1, name: 'Exposición', description: null, order: 3, type: 'MANUAL' as const };
  assert.equal(criterionPayloadFingerprint(input), criterionPayloadFingerprint({ ...input, name: '  Exposición ', description: '  ' }));
  const first = nextIdempotencyKey(null, input);
  assert.match(first.key, /^[A-Za-z0-9_-]{1,128}$/);
  assert.equal(nextIdempotencyKey(first, { ...input, name: ' Exposición ' }), first);
  assert.notEqual(nextIdempotencyKey(first, { ...input, order: 4 }).key, first.key);
  assert.notEqual(nextIdempotencyKey(first, { ...input, name: 'Otra' }).key, first.key);
});

test('criterionSaveError: clasifica el fallo según el contrato del backend', () => {
  for (const code of ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK']) {
    const result = criterionSaveError(failure(undefined, undefined, '', code));
    assert.equal(result.kind, 'uncertain');
    assert.doesNotMatch(result.text, /No se pudo conectar/);
  }
  assert.equal(criterionSaveError(failure(409, 'IDEMPOTENCY_KEY_IN_PROGRESS')).kind, 'uncertain');
  assert.deepEqual(criterionSaveError(failure(409, 'CRITERION_NAME_DUPLICATE', 'Ya existe un criterio activo con ese nombre en este curso y periodo')),
    { kind: 'nameDuplicate', text: 'Ya existe un criterio activo con ese nombre en este curso y periodo' });
  assert.equal(criterionSaveError(failure(422, 'IDEMPOTENCY_KEY_REUSED')).kind, 'reload');
  assert.deepEqual(criterionSaveError(failure(409, undefined, 'El orden ya existe en este curso y periodo')), { kind: 'error', text: 'El orden ya existe en este curso y periodo' });
  assert.equal(criterionSaveError(failure(undefined, undefined, '', 'ERR_NETWORK'), 'update').kind, 'error', 'el PATCH no es un alta incierta');
});

test('la vista muestra la nota de recálculo y el alta propone el siguiente orden', async () => {
  await mount({ lists: [base] }, async h => {
    assert.match(h.text(), /Los promedios del curso se recalculan en segundo plano/);
    await h.click('Crear criterio');
    assert.equal(h.field('order').props.value, 3);
  });
});

test('doble clic y Enter repetido no reenvían: un solo POST con su clave', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await mount({ lists: [base], post: async () => { await gate; return { status: 201, data: criterion(99, 'Exposición', 3) }; } }, async h => {
    await h.click('Crear criterio');
    await type(h, 'name', 'Exposición');
    await act(async () => { h.form().props.onSubmit({ preventDefault() {} }); h.form().props.onSubmit({ preventDefault() {} }); });
    await act(async () => { h.form().props.onSubmit({ preventDefault() {} }); });
    assert.equal(h.posts().length, 1);
    assert.ok(h.posts()[0]?.key);
    assert.equal(h.form().findByType('fieldset').props.disabled, true);
    assert.equal(h.form().findAllByType('button').find(b => text(b) === 'Guardando...')?.props.disabled, true);
    release();
    await flush();
    assert.equal(h.posts().length, 1);
    assert.match(h.text(), /Configuración del criterio guardada\. Los promedios del curso se recalculan en segundo plano/);
  });
});

test('timeout: aviso honesto, reintento con la misma clave y clave nueva si cambia nombre u orden', async () => {
  for (const code of ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK']) {
    await mount({ lists: [base], post: n => n < 4 ? failure(undefined, undefined, '', code) : { status: 201, data: criterion(99, 'Exposición', 3) } }, async h => {
      await h.click('Crear criterio');
      await type(h, 'name', 'Exposición');
      await h.submit();
      assert.match(h.text(), /El servidor sigue procesando\. Puede que el criterio ya se haya guardado: actualiza la lista antes de volver a intentar\./);
      assert.doesNotMatch(h.text(), /No se pudo conectar/);
      await h.submit();
      assert.equal(h.posts()[1]?.key, h.posts()[0]?.key, 'el reintento reutiliza la clave');
      await type(h, 'name', 'Exposición oral');
      await h.submit();
      assert.notEqual(h.posts()[2]?.key, h.posts()[1]?.key, 'otro nombre, otra clave');
      await type(h, 'order', '7');
      await h.submit();
      assert.notEqual(h.posts()[3]?.key, h.posts()[2]?.key, 'otro orden, otra clave');
      assert.equal(h.posts().length, 4, 'sin reintentos automáticos');
    });
  }
});

test('Actualizar lista recarga y recalcula el orden solo si el usuario no lo editó', async () => {
  const grown = [...base, criterion(3, 'Exposición', 3)];
  await mount({ lists: [base, grown], post: () => failure(undefined, undefined, '', 'ECONNABORTED') }, async h => {
    await h.click('Crear criterio');
    await type(h, 'name', 'Exposición');
    await h.submit();
    const gets = h.sent.filter(s => s.method === 'GET').length;
    await h.click('Actualizar lista');
    assert.equal(h.sent.filter(s => s.method === 'GET').length, gets + 1);
    assert.equal(h.field('order').props.value, 4, 'el orden pasó de 3 a 4');
    assert.equal(h.field('name').props.value, 'Exposición', 'el formulario sigue abierto');
  });
  await mount({ lists: [base, grown], post: () => failure(undefined, undefined, '', 'ECONNABORTED') }, async h => {
    await h.click('Crear criterio');
    await type(h, 'order', '9');
    await type(h, 'name', 'Otro');
    await h.submit();
    await h.click('Actualizar lista');
    assert.equal(h.field('order').props.value, 9, 'el orden escrito por el usuario se conserva');
  });
});

test('409 de clave en curso y 422 de clave reutilizada muestran su aviso con Actualizar lista', async () => {
  await mount({ lists: [base], post: n => n === 1 ? failure(409, 'IDEMPOTENCY_KEY_IN_PROGRESS') : failure(422, 'IDEMPOTENCY_KEY_REUSED') }, async h => {
    await h.click('Crear criterio');
    await type(h, 'name', 'Exposición');
    await h.submit();
    assert.match(h.text(), /Otra solicitud igual aún se está procesando\. Actualiza la lista en unos segundos\./);
    await h.submit();
    assert.equal(h.posts()[1]?.key, h.posts()[0]?.key);
    assert.match(h.text(), /Los datos cambiaron desde el intento anterior\. Actualiza la lista y revisa antes de guardar\./);
    assert.ok(h.renderer.root.findAllByType('button').some(b => text(b) === 'Actualizar lista'));
    await h.submit();
    assert.notEqual(h.posts()[2]?.key, h.posts()[1]?.key, 'tras el 422 la clave se regenera');
  });
});

test('409 de nombre duplicado: el mensaje queda junto al campo con aria-invalid en alta y edición', async () => {
  const message = 'Ya existe un criterio activo con ese nombre en este curso y periodo';
  await mount({ lists: [base], post: () => failure(409, 'CRITERION_NAME_DUPLICATE', message), patch: () => failure(409, 'CRITERION_NAME_DUPLICATE', message) }, async h => {
    await h.click('Crear criterio');
    await type(h, 'name', 'tarea');
    await h.submit();
    const check = () => {
      const name = h.field('name');
      assert.equal(name.props['aria-invalid'], true);
      assert.equal(name.props['aria-describedby'], 'criterion-name-error');
      assert.equal(text(h.form().findByProps({ id: 'criterion-name-error' })), message);
    };
    check();
    await type(h, 'name', 'tarea 2');
    assert.equal(h.field('name').props['aria-invalid'], undefined, 'al corregir el nombre el aviso se retira');
    await h.click('Cancelar');
    await h.click('Editar Examen');
    await type(h, 'name', 'Tarea');
    await h.submit();
    check();
    assert.equal(h.sent.filter(s => s.method === 'PATCH').length, 1);
  });
});

test('PATCH no envía Idempotency-Key y un 409 de orden sin code va al error general', async () => {
  await mount({ lists: [base], post: () => failure(409, undefined, 'El orden ya existe en este curso y periodo'), patch: () => ({ data: criterion(2, 'Examen final', 2) }) }, async h => {
    await h.click('Editar Examen');
    await type(h, 'name', 'Examen final');
    await h.submit();
    const patch = h.sent.find(s => s.method === 'PATCH')!;
    assert.equal(patch.key, undefined);
    assert.deepEqual(patch.body, { name: 'Examen final' });

    await h.click('Crear criterio');
    await type(h, 'name', 'Proyecto');
    await h.submit();
    assert.equal(h.field('name').props['aria-invalid'], undefined);
    const alert = h.form().findAll(n => n.props.role === 'alert');
    assert.equal(alert.length, 1);
    assert.match(text(alert[0]), /El orden ya existe en este curso y periodo/);
  });
});
