import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import axios, { AxiosError, isAxiosError, type AxiosResponse } from 'axios';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import VistaEgreso from '../feature/admin/vistas/(academico)/periodos/egreso/vistaEgreso';
import {
  adaptGraduationPreview, adaptGraduationResult, formatGraduationDate, graduationNotEndedMessage, graduationReasonLabel,
} from '../src/adapters/studentGraduationAdapter';
import { AuthContext } from '../src/contexts/AuthContext';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockToken } from '../src/mocks/http/mockAuth';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { academicPeriodsService } from '../src/services/admin/academicPeriodsService';
import { enrollmentCompleteErrorMessage, enrollmentsService } from '../src/services/admin/enrollmentsService';
import {
  isUncertainGraduation, studentGraduationErrorCode, studentGraduationErrorMessage, studentGraduationFailure,
} from '../src/services/admin/studentGraduationErrors';
import { GraduationContractError, studentGraduationService } from '../src/services/admin/studentGraduationService';
import httpClient from '../src/services/httpClient';
import type { GraduationConfirmResponse, GraduationPreviewResponse, GraduationPreviewRow } from '../src/types/studentGraduationApi';

// FRONT #202 (PR BACK #185, issue #145): egreso por lote y finalización de matrículas. Sin red; datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const row = (enrollmentId: number, studentId: number, fullName: string | null, over: Partial<GraduationPreviewRow> = {}): GraduationPreviewRow =>
  ({ enrollmentId, studentId, fullName, grade: 5, section: 'A', exclusionReason: null, ...over });
const excludedRow = (enrollmentId: number, studentId: number, name: string, reason: string | null, over: Partial<GraduationPreviewRow> = {}) =>
  row(enrollmentId, studentId, name, { exclusionReason: reason, ...over });

function previewOf(over: Partial<GraduationPreviewResponse> = {}): GraduationPreviewResponse {
  return {
    academicPeriodId: 2, canConfirm: true,
    candidates: [row(101, 11, 'Ana Prueba'), row(102, 12, 'Beto Prueba', { section: 'B' }), row(103, 13, 'Carla Prueba'), row(104, 13, 'Carla Prueba')],
    excluded: [
      excludedRow(201, 21, 'Lucía Pendiente', 'ENROLLMENT_NOT_COMPLETED'), excludedRow(202, 22, 'Andrés Pendiente', 'ENROLLMENT_NOT_COMPLETED'),
      excludedRow(203, 23, 'Fabiana Pendiente', 'ENROLLMENT_NOT_COMPLETED'), excludedRow(204, 24, 'Sebastián Egresado', 'ALREADY_GRADUATED'),
      excludedRow(301, 31, 'Otro Grado Secreto', 'NOT_FIFTH_SECONDARY', { grade: 4 }), excludedRow(302, 32, 'Primaria Secreta', 'NOT_FIFTH_SECONDARY'),
    ],
    ...over,
  };
}
const resultRow = (enrollmentId: number, studentId: number) => ({ enrollmentId, studentId, graduationDate: '2026-12-08', accessUntil: '2027-01-08' });
const confirmOk = (graduated: number[], already: number[] = []): GraduationConfirmResponse => ({
  graduated: graduated.map(id => resultRow(id, id - 90)), alreadyGraduated: already.map(id => resultRow(id, id - 90)),
});

function deferred<T = void>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const axiosError = (status?: number, data: unknown = {}) =>
  new AxiosError('PRIVATE DETAIL', 'ERR_TEST', undefined, undefined, status ? { status, data } as AxiosResponse : undefined);
const codeError = (status: number, code: string) => axiosError(status, { error: 'x', message: 'PRIVATE BACKEND TEXT', code });
function text(node: ReactTestInstance): string { return node.children.map(c => typeof c === 'string' ? c : text(c)).join(''); }

type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
const auth = (role: Auth['role']): Auth => ({ token: 'synthetic', role, status: 'authenticated', sessionValid: true,
  login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true });

// ---------------------------------------------------------------------------------------------- servicio

async function withAdapter(handler: (config: { method?: string; url?: string; data?: string }) => { status: number; data: unknown }, run: () => Promise<void>) {
  const original = httpClient.defaults.adapter;
  httpClient.defaults.adapter = async config => {
    const reply = handler(config);
    const response = { config, statusText: 'OK', headers: {}, ...reply } as AxiosResponse;
    if (reply.status >= 400) throw new AxiosError('failed', 'ERR_TEST', config, undefined, response);
    return response;
  };
  try { await run(); } finally { httpClient.defaults.adapter = original; }
}

test('preview: POST sin cuerpo a la ruta del periodo, con la forma y el periodo validados', async () => {
  const calls: { method?: string; url?: string; data?: string }[] = [];
  await withAdapter(config => { calls.push(config); return { status: 200, data: previewOf() }; }, async () => {
    const preview = await studentGraduationService.preview(2);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/v1/management/academic-periods/2/graduation/preview');
    assert.equal(calls[0].data, undefined);
    assert.equal(preview.candidates.length, 4);
  });
  await assert.rejects(studentGraduationService.preview(0));
  await assert.rejects(studentGraduationService.preview(1.5));
});

test('preview: respuesta malformada, de otro periodo o con filas repetidas se rechaza', async () => {
  const bad: unknown[] = [
    null, { ...previewOf(), academicPeriodId: 3 }, { ...previewOf(), canConfirm: 'yes' }, { ...previewOf(), candidates: null },
    { ...previewOf(), candidates: [row(1, 1, 'X', { exclusionReason: 'ALREADY_GRADUATED' })] },
    { ...previewOf(), excluded: [row(1, 1, 'X')] },
    { ...previewOf(), candidates: [row(0, 1, 'X')] },
    { ...previewOf(), candidates: [row(1, 1, 'X', { grade: 5.5 })] },
    { ...previewOf(), candidates: [row(1, 1, 'X')], excluded: [excludedRow(1, 2, 'Y', 'ALREADY_GRADUATED')] },
  ];
  for (const data of bad) {
    await withAdapter(() => ({ status: 200, data }), async () => {
      await assert.rejects(studentGraduationService.preview(2), (error: unknown) => error instanceof GraduationContractError);
    });
  }
});

test('confirm: envía solo enrollmentIds y exige que graduated + alreadyGraduated sean exactamente lo enviado', async () => {
  const calls: { url?: string; data?: string }[] = [];
  let reply: unknown = confirmOk([101, 102], [103]);
  await withAdapter(config => { calls.push(config); return { status: 200, data: reply }; }, async () => {
    const result = await studentGraduationService.confirm(2, [101, 102, 103]);
    assert.equal(calls[0].url, '/v1/management/academic-periods/2/graduation/confirm');
    assert.deepEqual(JSON.parse(calls[0].data ?? ''), { enrollmentIds: [101, 102, 103] });
    assert.equal(result.graduated.length, 2);
    for (const wrong of [confirmOk([101, 102]), confirmOk([101, 102, 103, 104]), confirmOk([101, 102, 999]), confirmOk([101, 101], [102])]) {
      reply = wrong;
      await assert.rejects(studentGraduationService.confirm(2, [101, 102, 103]), (error: unknown) => error instanceof GraduationContractError);
    }
    reply = { graduated: [{ ...resultRow(101, 11), graduationDate: '08/12/2026' }], alreadyGraduated: [] };
    await assert.rejects(studentGraduationService.confirm(2, [101]));
    reply = { graduated: 'x', alreadyGraduated: [] };
    await assert.rejects(studentGraduationService.confirm(2, [101]));
  });
});

test('confirm: alreadyGraduated acepta fechas nulas; graduated las exige', async () => {
  let reply: unknown = { graduated: [resultRow(101, 11)], alreadyGraduated: [{ enrollmentId: 102, studentId: 12, graduationDate: null, accessUntil: null }] };
  await withAdapter(() => ({ status: 200, data: reply }), async () => {
    const result = await studentGraduationService.confirm(2, [101, 102]);
    assert.equal(result.alreadyGraduated[0].graduationDate, null);
    const view = adaptGraduationResult(result, adaptGraduationPreview(previewOf()));
    assert.ok(view.rows.some(r => r.text === 'Ya había egresado'));
    reply = { graduated: [{ ...resultRow(101, 11), accessUntil: null }], alreadyGraduated: [] };
    await assert.rejects(studentGraduationService.confirm(2, [101]), (error: unknown) => error instanceof GraduationContractError);
  });
});

test('confirm: ids vacíos, repetidos o no positivos no llegan a la red', async () => {
  let requests = 0;
  await withAdapter(() => { requests++; return { status: 200, data: confirmOk([1]) }; }, async () => {
    for (const ids of [[], [1, 1], [0], [-3], [1.5]]) await assert.rejects(studentGraduationService.confirm(2, ids));
    await assert.rejects(studentGraduationService.confirm(0, [1]));
  });
  assert.equal(requests, 0);
});

test('finalizar matrícula: PATCH exacto sin cuerpo y respuesta validada', async () => {
  const calls: { method?: string; url?: string; data?: string }[] = [];
  let reply: unknown = { enrollmentId: 201, studentId: 21, status: 'COMPLETED' };
  await withAdapter(config => { calls.push(config); return { status: 200, data: reply }; }, async () => {
    assert.equal((await enrollmentsService.complete(21, 201)).status, 'COMPLETED');
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, '/v1/management/students/21/enrollments/201/complete');
    assert.equal(calls[0].data, undefined);
    for (const wrong of [{ enrollmentId: 201, studentId: 21, status: 'ACTIVE' }, { enrollmentId: 202, studentId: 21, status: 'COMPLETED' }, null]) {
      reply = wrong;
      await assert.rejects(enrollmentsService.complete(21, 201));
    }
    await assert.rejects(enrollmentsService.complete(0, 201));
  });
});

// ---------------------------------------------------------------------------------------------- errores

test('errores: el código solo cuenta con su estado HTTP y el texto nunca viene del servidor', () => {
  assert.equal(studentGraduationErrorCode(codeError(409, 'GRADUATION_CANDIDATES_CHANGED')), 'GRADUATION_CANDIDATES_CHANGED');
  assert.equal(studentGraduationErrorCode(codeError(400, 'GRADUATION_CANDIDATES_CHANGED')), null);
  assert.equal(studentGraduationErrorCode(codeError(409, 'CODIGO_NUEVO')), null);
  const cases: [unknown, string][] = [
    [codeError(409, 'GRADUATION_PERIOD_NOT_ENDED'), 'PERIOD_NOT_ENDED'], [codeError(409, 'GRADUATION_CANDIDATES_CHANGED'), 'LIST_CHANGED'],
    [codeError(404, 'ENROLLMENT_NOT_FOUND'), 'LIST_CHANGED'], [codeError(400, 'VALIDATION_ERROR'), 'LIST_CHANGED'],
    [codeError(404, 'ACADEMIC_PERIOD_NOT_FOUND'), 'PERIOD_NOT_FOUND'], [axiosError(403, { error: 'Forbidden' }), 'FORBIDDEN'],
    [axiosError(401), 'UNAUTHORIZED'], [axiosError(500, { code: 'X' }), 'UNCERTAIN'], [axiosError(), 'UNCERTAIN'], [new Error('x'), 'UNCERTAIN'],
    [axiosError(409), 'OTHER'], [axiosError(404), 'OTHER'],
  ];
  for (const [error, expected] of cases) {
    assert.equal(studentGraduationFailure(error), expected);
    assert.doesNotMatch(studentGraduationErrorMessage(error), /PRIVATE|DETAIL/);
  }
  assert.equal(isUncertainGraduation(axiosError(503)), true);
  assert.equal(isUncertainGraduation(axiosError(409)), false);
  assert.match(studentGraduationErrorMessage(codeError(409, 'GRADUATION_CANDIDATES_CHANGED')), /La lista cambió; revisa la nueva vista previa/);
  for (const status of [400, 401, 403, 404, 409, 500]) assert.doesNotMatch(enrollmentCompleteErrorMessage(axiosError(status, { message: 'PRIVATE BACKEND TEXT' })), /PRIVATE/);
  assert.match(enrollmentCompleteErrorMessage(axiosError(409)), /ya no está activa/);
});

// ---------------------------------------------------------------------------------------------- adaptador

test('adaptador: motivos traducidos, motivo desconocido y nulos', () => {
  assert.equal(graduationReasonLabel('NOT_FIFTH_SECONDARY'), 'No cursa 5.º de secundaria');
  assert.equal(graduationReasonLabel('ENROLLMENT_NOT_COMPLETED'), 'La matrícula no está finalizada');
  assert.equal(graduationReasonLabel('ALREADY_GRADUATED'), 'Ya egresó');
  assert.equal(graduationReasonLabel('STUDENT_NOT_ELIGIBLE'), 'Su estado no permite el egreso (retirado o de baja)');
  assert.equal(graduationReasonLabel('ACTIVE_ENROLLMENT_EXISTS'), 'Tiene una matrícula activa');
  for (const unknown of ['MOTIVO_NUEVO', null, undefined, '', 'toString']) assert.equal(graduationReasonLabel(unknown), 'Motivo no disponible');
  const view = adaptGraduationPreview(previewOf({
    candidates: [row(1, 1, null, { section: null })], excluded: [excludedRow(2, 2, '  ', 'ALREADY_GRADUATED', { section: ' ' })],
  }));
  assert.equal(view.candidates[0].name, 'Nombre no disponible');
  assert.equal(view.candidates[0].sectionLabel, '5.º');
  assert.equal(view.excluded[0].name, 'Nombre no disponible');
  assert.equal(view.excluded[0].sectionLabel, '5.º');
});

test('adaptador: un motivo desconocido o ausente no se nombra, solo se cuenta (privacidad)', () => {
  const view = adaptGraduationPreview(previewOf({
    candidates: [], excluded: [excludedRow(2, 2, 'Nombre Reservado', 'MOTIVO_NUEVO'), excludedRow(3, 3, 'Otro Reservado', null, { exclusionReason: null }), excludedRow(4, 4, 'Grado Reservado', 'NOT_FIFTH_SECONDARY')],
  }));
  assert.equal(view.excluded.length, 0);
  assert.equal(view.otherGradesCount, 3);
  assert.equal(view.otherGradesLabel, '3 matrículas de otros grados o sin motivo reconocido no participan en el egreso.');
  assert.doesNotMatch(JSON.stringify(view), /Reservado|MOTIVO_NUEVO/);
  assert.equal(view.isEmpty, true);
  assert.equal(adaptGraduationPreview(previewOf({ candidates: [], excluded: [excludedRow(2, 2, 'X', 'MOTIVO_NUEVO')] })).otherGradesLabel, '1 matrícula de otros grados o sin motivo reconocido no participa en el egreso.');
});

test('adaptador: sección «5.º B», N de alumnos distintos con matrículas, y otros grados solo como conteo', () => {
  const view = adaptGraduationPreview(previewOf());
  assert.deepEqual(view.candidates.map(r => r.sectionLabel), ['5.º A', '5.º B', '5.º A', '5.º A']);
  assert.equal(view.studentCount, 3);
  assert.equal(view.enrollmentCount, 4);
  assert.equal(view.countLabel, '3 alumnos (4 matrículas)');
  assert.deepEqual(view.enrollmentIds, [101, 102, 103, 104]);
  assert.equal(view.otherGradesCount, 2);
  assert.equal(view.otherGradesLabel, '2 matrículas de otros grados no participan en el egreso.');
  assert.deepEqual(view.excluded.map(r => r.name), ['Lucía Pendiente', 'Andrés Pendiente', 'Fabiana Pendiente', 'Sebastián Egresado']);
  assert.equal(view.pendingCompletion.length, 3);
  assert.doesNotMatch(JSON.stringify(view), /Secret/);
  const same = adaptGraduationPreview(previewOf({ candidates: [row(1, 1, 'A'), row(2, 2, 'B')], excluded: [] }));
  assert.equal(same.countLabel, '2 alumnos');
  assert.equal(adaptGraduationPreview(previewOf({ candidates: [row(1, 1, 'A')], excluded: [] })).countLabel, '1 alumno');
  assert.equal(adaptGraduationPreview(previewOf({ candidates: [], excluded: [excludedRow(9, 9, 'X', 'NOT_FIFTH_SECONDARY')] })).isEmpty, true);
  assert.equal(adaptGraduationPreview(previewOf({ candidates: [], excluded: [] })).otherGradesLabel, null);
});

test('adaptador: fechas es-PE de Lima y aviso del periodo con o sin fecha', () => {
  assert.equal(formatGraduationDate('2026-12-08'), '08/12/2026');
  for (const bad of [null, undefined, '', '2026-12-08T00:00:00Z', 'ayer', '2026-13-45']) assert.equal(formatGraduationDate(bad), 'Sin fecha');
  assert.equal(graduationNotEndedMessage('2026-12-18'), 'El periodo termina el 18/12/2026; el egreso se confirma desde el día siguiente.');
  assert.doesNotMatch(graduationNotEndedMessage(null), /\d{2}\/\d{2}/);
});

test('adaptador: resultado por alumno unido a la vista previa; omitidos con su motivo', () => {
  const view = adaptGraduationPreview(previewOf());
  const result = adaptGraduationResult(confirmOk([101, 102, 103], [104]), view);
  const byName = (name: string) => result.rows.filter(r => r.name === name).map(r => r.text);
  assert.deepEqual(byName('Ana Prueba'), ['Egresado el 08/12/2026; el apoderado puede consultar hasta 08/01/2027']);
  assert.deepEqual(byName('Carla Prueba'), ['Egresado el 08/12/2026; el apoderado puede consultar hasta 08/01/2027', 'Ya había egresado']);
  assert.deepEqual(byName('Lucía Pendiente'), ['Omitido: La matrícula no está finalizada']);
  assert.equal(result.rows.length, 4 + 4);
  assert.doesNotMatch(JSON.stringify(result), /Secret/);
  const unknown = adaptGraduationResult(confirmOk([999]), view);
  assert.equal(unknown.rows[0].name, 'Nombre no disponible');
});

// ---------------------------------------------------------------------------------------------- vista

interface Stubs {
  role?: Auth['role'];
  preview?: (id: number, signal?: AbortSignal) => Promise<GraduationPreviewResponse>;
  confirm?: (id: number, ids: readonly number[]) => Promise<GraduationConfirmResponse>;
  complete?: (studentId: number, enrollmentId: number) => Promise<unknown>;
  period?: () => Promise<{ id: number; name: string; startDate: string; endDate: string; active: boolean; current: boolean }>;
}
interface Harness {
  renderer: ReactTestRenderer;
  calls: { preview: number; confirm: number; complete: number };
  text: () => string;
  button: (label: string) => ReactTestInstance | undefined;
  byLabel: (label: string) => ReactTestInstance;
  click: (label: string) => Promise<void>;
  clickLabel: (label: string) => Promise<void>;
  links: () => string[];
}

async function mount(stubs: Stubs, run: (h: Harness) => Promise<void>) {
  const old = {
    preview: studentGraduationService.preview, confirm: studentGraduationService.confirm, complete: enrollmentsService.complete, getById: academicPeriodsService.getById,
  };
  const calls = { preview: 0, confirm: 0, complete: 0 };
  studentGraduationService.preview = async (id, signal) => { calls.preview++; return (stubs.preview ?? (async () => previewOf()))(id, signal); };
  studentGraduationService.confirm = async (id, ids) => { calls.confirm++; return (stubs.confirm ?? (async () => { throw new Error('unexpected confirm'); }))(id, ids); };
  enrollmentsService.complete = (async (studentId: number, enrollmentId: number) => {
    calls.complete++;
    return (stubs.complete ?? (async () => { throw new Error('unexpected complete'); }))(studentId, enrollmentId);
  }) as typeof enrollmentsService.complete;
  academicPeriodsService.getById = stubs.period ?? (async () => ({ id: 2, name: 'Año escolar 2025', startDate: '2025-03-03', endDate: '2025-12-19', active: false, current: false }));
  const globals = ['window', 'document', 'HTMLElement', 'self'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  const doc = { activeElement: null as unknown, body: { style: { overflow: '' } } };
  class Element { focus() { doc.activeElement = this; } querySelectorAll() { return []; } }
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Element });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => {
      renderer = create(<AuthContext.Provider value={auth(stubs.role ?? 'ADMINISTRADOR')}><VistaEgreso periodId={2} /></AuthContext.Provider>,
        { createNodeMock: () => new Element() });
    });
    const button = (label: string) => renderer.root.findAllByType('button').find(node => text(node) === label);
    const byLabel = (label: string) => renderer.root.findAll(n => typeof n.type === 'string' && n.props['aria-label'] === label)[0];
    await run({
      renderer, calls, text: () => text(renderer.root), button, byLabel,
      click: async label => { const node = button(label); assert.ok(node, label); assert.equal(!!node.props.disabled, false, `${label} deshabilitado`); await act(async () => { node.props.onClick(); }); },
      clickLabel: async label => { const node = byLabel(label); assert.ok(node, label); assert.equal(!!node.props.disabled, false, label); await act(async () => { node.props.onClick(); }); },
      links: () => renderer.root.findAllByType('a').map(n => String(n.props.href)),
    });
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    studentGraduationService.preview = old.preview; studentGraduationService.confirm = old.confirm;
    enrollmentsService.complete = old.complete; academicPeriodsService.getById = old.getById;
    for (const [name, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
}

async function openDialog(h: Harness) {
  await h.click('Confirmar egreso...');
  assert.ok(h.byLabel('Confirmación del egreso'));
}
const numberInput = (h: Harness) => h.renderer.root.findAll(n => n.type === 'input' && n.props.inputMode === 'numeric')[0];
async function fillDialog(h: Harness, typed = '3', checked = true) {
  await act(async () => { numberInput(h).props.onChange({ target: { value: typed } }); });
  await act(async () => { h.byLabel('Entiendo que el egreso es irreversible').props.onChange({ target: { checked } }); });
}
const submitDialog = (h: Harness) => act(async () => { h.byLabel('Confirmación del egreso').props.onSubmit({ preventDefault() {} }); });

test('vista: carga, lista de candidatos con «Se egresará», excluidos con motivo y otros grados solo contados', async () => {
  const gate = deferred<GraduationPreviewResponse>();
  await mount({ preview: () => gate.promise }, async h => {
    assert.match(h.text(), /Cargando la vista previa del egreso/);
    assert.equal(h.button('Confirmar egreso...'), undefined);
    await act(async () => { gate.resolve(previewOf()); });
    const page = h.text();
    assert.match(page, /Año escolar 2025/);
    assert.match(page, /Ana Prueba.*5\.º A.*Se egresará/);
    assert.match(page, /Se egresarán \(3 alumnos \(4 matrículas\)\)/);
    assert.match(page, /Lucía Pendiente.*5\.º A.*La matrícula no está finalizada/);
    assert.match(page, /Sebastián Egresado.*Ya egresó/);
    assert.match(page, /2 matrículas de otros grados no participan en el egreso/);
    assert.doesNotMatch(page, /Secreto|Secreta|NOT_FIFTH|ENROLLMENT_NOT/);
    assert.deepEqual(h.links().filter(l => l.includes('periodos')), ['/administrador/periodos']);
  });
});

test('vista: vacío, error con Reintentar, 403 y 404 del periodo', async () => {
  await mount({ preview: async () => previewOf({ candidates: [], excluded: [excludedRow(9, 9, 'Otro Grado Secreto', 'NOT_FIFTH_SECONDARY')] }) }, async h => {
    assert.match(h.text(), /No hay alumnos de 5\.º de secundaria para egresar en este periodo/);
    assert.doesNotMatch(h.text(), /Secreto/);
    assert.equal(h.button('Confirmar egreso...'), undefined);
  });
  let attempts = 0;
  await mount({ preview: async () => { if (++attempts === 1) throw axiosError(500); return previewOf(); } }, async h => {
    assert.match(h.text(), /No se pudo completar la operación/);
    await h.click('Reintentar');
    assert.equal(attempts, 2);
    assert.match(h.text(), /Ana Prueba/);
  });
  await mount({ preview: async () => { throw axiosError(403, { error: 'Forbidden', message: 'PRIVATE' }); } }, async h => {
    assert.match(h.text(), /No tienes permiso para esta acción/); assert.doesNotMatch(h.text(), /PRIVATE/);
    assert.equal(h.button('Reintentar'), undefined);
  });
  await mount({ preview: async () => { throw codeError(404, 'ACADEMIC_PERIOD_NOT_FOUND'); } }, async h => {
    assert.match(h.text(), /El periodo académico ya no existe/);
    assert.ok(h.links().includes('/administrador/periodos'));
    assert.doesNotMatch(h.text(), /PRIVATE/);
  });
});

test('vista: roles distintos de ADMINISTRADOR no hacen ninguna petición ni ven botones', async () => {
  for (const role of ['DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'] as const) {
    await mount({ role }, async h => {
      assert.match(h.text(), /No tienes acceso al egreso de alumnos/);
      assert.equal(h.calls.preview, 0);
      assert.equal(h.button('Confirmar egreso...'), undefined);
      assert.equal(h.button('Actualizar'), undefined);
    });
  }
});

test('vista: con canConfirm=false avisa la fecha del periodo y no ofrece confirmar; sin fecha el aviso no la inventa', async () => {
  await mount({ preview: async () => previewOf({ canConfirm: false }) }, async h => {
    assert.match(h.text(), /El periodo termina el 19\/12\/2025; el egreso se confirma desde el día siguiente\./);
    assert.equal(h.button('Confirmar egreso...'), undefined);
    assert.match(h.text(), /Ana Prueba/);
  });
  await mount({ preview: async () => previewOf({ canConfirm: false }), period: async () => { throw axiosError(500); } }, async h => {
    assert.match(h.text(), /desde el día siguiente a la fecha final del periodo/);
    assert.doesNotMatch(h.text(), /\d{2}\/\d{2}\/\d{4}/);
  });
  await mount({ preview: async () => previewOf({ candidates: [], excluded: [excludedRow(201, 21, 'Lucía Pendiente', 'ENROLLMENT_NOT_COMPLETED')] }) }, async h => {
    assert.equal(h.button('Confirmar egreso...'), undefined);
    assert.match(h.text(), /No hay alumnos listos para egresar/);
  });
});

test('diálogo: número incorrecto o casilla sin marcar bloquea; correcto envía un único POST con los ids exactos', async () => {
  const sent: (readonly number[])[] = [];
  const gate = deferred<GraduationConfirmResponse>();
  await mount({ confirm: (_id, ids) => { sent.push(ids); return gate.promise; } }, async h => {
    await openDialog(h);
    assert.match(h.text(), /irreversible/);
    assert.match(h.text(), /un mes calendario de lectura/);
    const confirmButton = () => h.button('Confirmar egreso')!;
    assert.equal(confirmButton().props.disabled, true);
    await fillDialog(h, '4'); assert.equal(confirmButton().props.disabled, true);
    await fillDialog(h, '3', false); assert.equal(confirmButton().props.disabled, true);
    await submitDialog(h); assert.equal(sent.length, 0); assert.match(h.text(), /Escribe la cantidad de alumnos y marca la casilla/);
    await fillDialog(h, ' 3 ', true); assert.equal(confirmButton().props.disabled, false);
    await submitDialog(h);
    await submitDialog(h);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], [101, 102, 103, 104]);
    assert.equal(h.button('Cancelar')?.props.disabled, true);
    await act(async () => { gate.resolve(confirmOk([101, 102, 103], [104])); });
    assert.equal(sent.length, 1);
  });
});

test('éxito: estado completado sin reenvío, resultado por alumno y solo «Volver a periodos»', async () => {
  let posts = 0;
  await mount({ confirm: async () => { posts++; return confirmOk([101, 102, 103], [104]); } }, async h => {
    await openDialog(h); await fillDialog(h); await submitDialog(h);
    const page = h.text();
    assert.match(page, /Egreso completado/);
    assert.match(page, /Ana Prueba:Egresado el 08\/12\/2026; el apoderado puede consultar hasta 08\/01\/2027/);
    assert.match(page, /Carla Prueba:Ya había egresado/);
    assert.match(page, /Lucía Pendiente:Omitido: La matrícula no está finalizada/);
    assert.equal(h.renderer.root.findAllByType('button').length, 0);
    assert.ok(h.links().includes('/administrador/periodos'));
    assert.equal(posts, 1);
  });
});

test('409 CANDIDATES_CHANGED, 400 y 404 de matrícula descartan la vista previa, la recargan y no reintentan', async () => {
  for (const failure of [codeError(409, 'GRADUATION_CANDIDATES_CHANGED'), codeError(400, 'VALIDATION_ERROR'), codeError(404, 'ENROLLMENT_NOT_FOUND')]) {
    let previews = 0, posts = 0;
    await mount({
      preview: async () => { previews++; return previews === 1 ? previewOf() : previewOf({ candidates: [row(105, 15, 'Nuevo Candidato')] }); },
      confirm: async () => { posts++; throw failure; },
    }, async h => {
      await openDialog(h); await fillDialog(h); await submitDialog(h);
      assert.equal(posts, 1); assert.equal(previews, 2);
      assert.match(h.text(), /La lista cambió; revisa la nueva vista previa/);
      assert.match(h.text(), /Nuevo Candidato/); assert.doesNotMatch(h.text(), /Ana Prueba|PRIVATE/);
      assert.equal(h.byLabel('Confirmación del egreso'), undefined);
      assert.equal(posts, 1);
    });
  }
});

test('409 PERIOD_NOT_ENDED cierra el diálogo y recarga la vista previa', async () => {
  let previews = 0;
  await mount({
    preview: async () => { previews++; return previews === 1 ? previewOf() : previewOf({ canConfirm: false }); },
    confirm: async () => { throw codeError(409, 'GRADUATION_PERIOD_NOT_ENDED'); },
  }, async h => {
    await openDialog(h); await fillDialog(h); await submitDialog(h);
    assert.equal(previews, 2);
    assert.equal(h.byLabel('Confirmación del egreso'), undefined);
    assert.match(h.text(), /El periodo aún no termina/);
    assert.equal(h.button('Confirmar egreso...'), undefined);
  });
});

test('403 al confirmar muestra el mensaje de permisos y deja la vista previa', async () => {
  await mount({ confirm: async () => { throw axiosError(403, { message: 'PRIVATE' }); } }, async h => {
    await openDialog(h); await fillDialog(h); await submitDialog(h);
    assert.match(h.text(), /No tienes permiso para esta acción/); assert.doesNotMatch(h.text(), /PRIVATE/);
    assert.match(h.text(), /Ana Prueba/);
  });
});

test('error de red o 5xx al confirmar: estado ambiguo, bloquea confirmar y solo ofrece «Verificar estado»', async () => {
  for (const failure of [axiosError(), axiosError(503), new GraduationContractError('x')]) {
    let previews = 0, posts = 0;
    await mount({
      preview: async () => { previews++; return previewOf(); },
      confirm: async () => { posts++; throw failure; },
    }, async h => {
      await openDialog(h); await fillDialog(h); await submitDialog(h);
      assert.equal(posts, 1); assert.equal(previews, 1);
      assert.match(h.text(), /No repitas el egreso|Actualiza para verificar/);
      assert.equal(h.button('Confirmar egreso...'), undefined);
      assert.equal(h.button('Actualizar'), undefined);
      assert.deepEqual(h.renderer.root.findAllByType('button').map(text), ['Verificar estado']);
      await h.click('Verificar estado');
      assert.equal(previews, 2); assert.equal(posts, 1);
      assert.match(h.text(), /Se verificó el estado actual/);
    });
  }
});

test('finalizar matrícula: botón solo en ENROLLMENT_NOT_COMPLETED, con confirmación, PATCH exacto y recarga', async () => {
  const completed: [number, number][] = [];
  let previews = 0;
  await mount({
    preview: async () => { previews++; return previews === 1 ? previewOf() : previewOf({ excluded: previewOf().excluded.filter(r => r.enrollmentId !== 201) }); },
    complete: async (studentId, enrollmentId) => { completed.push([studentId, enrollmentId]); return {}; },
  }, async h => {
    const labels = h.renderer.root.findAllByType('button').map(n => n.props['aria-label'] as string | undefined).filter((l): l is string => !!l && l.startsWith('Finalizar'));
    assert.deepEqual(labels, ['Finalizar matrícula de Lucía Pendiente', 'Finalizar matrícula de Andrés Pendiente', 'Finalizar matrícula de Fabiana Pendiente']);
    await h.clickLabel('Finalizar matrícula de Lucía Pendiente');
    assert.match(h.text(), /¿Finalizar la matrícula de Lucía Pendiente\?/);
    await h.click('No, cancelar'); assert.equal(completed.length, 0);
    await h.clickLabel('Finalizar matrícula de Lucía Pendiente');
    await act(async () => { h.byLabel('Finalizar matrícula').props.onSubmit({ preventDefault() {} }); });
    assert.deepEqual(completed, [[21, 201]]);
    assert.equal(previews, 2);
    assert.match(h.text(), /Matrícula de Lucía Pendiente finalizada/);
    assert.equal(h.byLabel('Finalizar matrícula de Lucía Pendiente'), undefined);
  });
});

test('finalizar matrícula: un fallo muestra su motivo y recarga; el doble envío hace una sola llamada', async () => {
  const gate = deferred();
  let previews = 0;
  await mount({
    preview: async () => { previews++; return previewOf(); },
    complete: async () => { await gate.promise; throw axiosError(409, { message: 'PRIVATE' }); },
  }, async h => {
    await h.clickLabel('Finalizar matrícula de Lucía Pendiente');
    const submit = () => act(async () => { h.byLabel('Finalizar matrícula').props.onSubmit({ preventDefault() {} }); });
    await submit();
    assert.equal(h.calls.complete, 1);
    assert.equal(h.byLabel('Finalizar matrícula de Andrés Pendiente').props.disabled, true);
    assert.equal(h.button('Actualizar')?.props.disabled, true);
    await act(async () => { gate.resolve(); });
    assert.equal(h.calls.complete, 1);
    assert.match(h.text(), /Lucía Pendiente: La matrícula ya no está activa/); assert.doesNotMatch(h.text(), /PRIVATE/);
    assert.equal(previews, 2);
  });
});

test('finalizar todas: secuencial, con avance, se detiene en el primer fallo, resultado por alumno y recarga', async () => {
  const gates = [deferred(), deferred(), deferred()];
  const started: number[] = [];
  let previews = 0;
  await mount({
    preview: async () => { previews++; return previewOf(); },
    complete: async (_s, enrollmentId) => { const i = started.push(enrollmentId) - 1; await gates[i].promise; },
  }, async h => {
    assert.match(h.text(), /Finalizar todas las pendientes \(3\)/);
    await h.click('Finalizar todas las pendientes (3)');
    assert.match(h.text(), /¿Finalizar las 3 matrículas pendientes\?/);
    await h.click('No, cancelar'); assert.deepEqual(started, []);
    await h.click('Finalizar todas las pendientes (3)');
    await act(async () => { h.byLabel('Finalizar matrículas pendientes').props.onSubmit({ preventDefault() {} }); });
    assert.deepEqual(started, [201]);
    assert.match(h.text(), /Finalizando 1 de 3\.\.\./);
    assert.equal(h.button('Finalizar todas las pendientes (3)')?.props.disabled, true);
    assert.equal(h.button('Confirmar egreso...')?.props.disabled, true);
    await act(async () => { gates[0].resolve(); });
    assert.deepEqual(started, [201, 202]);
    assert.match(h.text(), /Finalizando 2 de 3\.\.\./);
    await act(async () => { gates[1].reject(axiosError(409)); });
    assert.deepEqual(started, [201, 202]);
    const page = h.text();
    assert.match(page, /Finalización de matrículas terminada/);
    assert.match(page, /Lucía Pendiente:Finalizada/);
    assert.match(page, /Andrés Pendiente:No se pudo finalizar\. La matrícula ya no está activa/);
    assert.match(page, /Fabiana Pendiente:No intentada: el proceso se detuvo/);
    assert.equal(previews, 2);
    assert.equal(h.byLabel('Finalizar matrícula de Lucía Pendiente').props.disabled, false);
  });
});

test('finalizar todas: si el componente se desmonta no se llama a las matrículas restantes', async () => {
  const gate = deferred();
  const started: number[] = [];
  await mount({ complete: async (_s, enrollmentId) => { started.push(enrollmentId); await gate.promise; } }, async h => {
    await h.click('Finalizar todas las pendientes (3)');
    await act(async () => { h.byLabel('Finalizar matrículas pendientes').props.onSubmit({ preventDefault() {} }); });
    assert.deepEqual(started, [201]);
    await act(async () => { h.renderer.unmount(); });
    await act(async () => { gate.resolve(); });
    assert.deepEqual(started, [201]);
  });
});

test('finalizar: un rol sin permiso no llega a la vista ni finaliza nada', async () => {
  await mount({ role: 'DIRECTIVO' }, async h => {
    assert.equal(h.renderer.root.findAllByType('button').length, 0);
    assert.equal(h.calls.complete, 0);
  });
});

test('vista: con canConfirm=false y sin candidatos el aviso del periodo acompaña al estado vacío', async () => {
  await mount({ preview: async () => previewOf({ canConfirm: false, candidates: [], excluded: [] }) }, async h => {
    assert.match(h.text(), /El periodo termina el 19\/12\/2025; el egreso se confirma desde el día siguiente\./);
    assert.match(h.text(), /No hay alumnos de 5\.º de secundaria para egresar en este periodo/);
  });
});

test('vista: la vista previa se pinta aunque la lectura del periodo tarde, y luego se completa el aviso', async () => {
  const gate = deferred<{ id: number; name: string; startDate: string; endDate: string; active: boolean; current: boolean }>();
  await mount({ preview: async () => previewOf({ canConfirm: false }), period: () => gate.promise }, async h => {
    assert.match(h.text(), /Ana Prueba/);
    assert.match(h.text(), /desde el día siguiente a la fecha final del periodo/);
    await act(async () => { gate.resolve({ id: 2, name: 'Año escolar 2025', startDate: '2025-03-03', endDate: '2025-12-19', active: false, current: false }); });
    assert.match(h.text(), /El periodo termina el 19\/12\/2025/);
  });
});

test('diálogo: el nombre accesible de la cifra es el texto visible y el aviso de validación lo describe', async () => {
  await mount({}, async h => {
    await openDialog(h);
    const input = numberInput(h);
    assert.equal(input.props['aria-label'], undefined);
    assert.equal(input.props['aria-describedby'], undefined);
    assert.match(h.text(), /Escribe 3 para confirmar/);
    await submitDialog(h);
    assert.equal(numberInput(h).props['aria-describedby'], 'graduation-validation');
    assert.ok(h.renderer.root.findAll(n => n.type === 'div' && n.props.id === 'graduation-validation').length === 1);
  });
});

test('«Verificar estado» anuncia la verificación solo si la nueva vista previa carga bien', async () => {
  let previews = 0;
  await mount({
    preview: async () => { if (++previews === 2) throw axiosError(500); return previewOf(); },
    confirm: async () => { throw axiosError(); },
  }, async h => {
    await openDialog(h); await fillDialog(h); await submitDialog(h);
    await h.click('Verificar estado');
    assert.equal(previews, 2);
    assert.doesNotMatch(h.text(), /Se verificó el estado actual/);
    assert.match(h.text(), /No se pudo completar la operación/);
    await h.click('Reintentar');
    assert.doesNotMatch(h.text(), /Se verificó el estado actual/);
  });
});

test('finalizar: un doble envío del diálogo finaliza y recarga una sola vez', async () => {
  let previews = 0;
  await mount({ preview: async () => { previews++; return previewOf(); }, complete: async () => ({}) }, async h => {
    await h.clickLabel('Finalizar matrícula de Lucía Pendiente');
    const form = h.byLabel('Finalizar matrícula');
    await act(async () => { form.props.onSubmit({ preventDefault() {} }); form.props.onSubmit({ preventDefault() {} }); });
    assert.equal(h.calls.complete, 1);
    assert.equal(previews, 2);
  });
});

// ---------------------------------------------------------------------------------------------- MOCK

const NOW = new Date('2026-12-08T15:00:00Z');
function mockApi() {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const api = axios.create({ baseURL: 'http://localhost:8080/api', adapter: createMockAdapter({ latencyMs: 0, store, warn: () => {} }), validateStatus: () => true });
  const as = (email: string, role: Parameters<typeof createMockToken>[1]) => ({ headers: { Authorization: `Bearer ${createMockToken(email, role)}` } });
  return { api, store, admin: as('admin@demo.local', 'ADMINISTRADOR'), secretary: as('secretaria@demo.local', 'DIRECTIVO') };
}
const PREVIEW = '/v1/management/academic-periods/2/graduation/preview';
const CONFIRM = '/v1/management/academic-periods/2/graduation/confirm';

test('MOCK: solo ADMINISTRADOR; vista previa con un excluido por motivo, otros grados y alumno con dos matrículas', async () => {
  const { api, admin, secretary } = mockApi();
  assert.equal((await api.post(PREVIEW, undefined, secretary)).status, 403);
  assert.equal((await api.post(PREVIEW)).status, 401);
  assert.equal((await api.post(CONFIRM, { enrollmentIds: [9001] }, secretary)).status, 403);
  const preview = (await api.post<GraduationPreviewResponse>(PREVIEW, undefined, admin)).data;
  assert.equal(preview.academicPeriodId, 2); assert.equal(preview.canConfirm, true);
  assert.deepEqual(preview.candidates.map(r => r.enrollmentId).sort(), [9001, 9002, 9003, 9004, 9005, 9006]);
  const reasons = new Set(preview.excluded.map(r => r.exclusionReason));
  for (const reason of ['NOT_FIFTH_SECONDARY', 'ENROLLMENT_NOT_COMPLETED', 'ALREADY_GRADUATED', 'STUDENT_NOT_ELIGIBLE', 'ACTIVE_ENROLLMENT_EXISTS']) assert.ok(reasons.has(reason), reason);
  assert.ok(preview.excluded.filter(r => r.exclusionReason === 'ENROLLMENT_NOT_COMPLETED').length >= 3);
  assert.equal(adaptGraduationPreview(preview).countLabel, '5 alumnos (6 matrículas)');
  assert.equal((await api.post(PREVIEW.replace('/2/', '/99/'), undefined, admin)).data.code, 'ACADEMIC_PERIOD_NOT_FOUND');
  const current = (await api.post<GraduationPreviewResponse>(PREVIEW.replace('/2/', '/1/'), undefined, admin)).data;
  assert.equal(current.canConfirm, false);
});

test('MOCK: confirm egresa, repetir devuelve alreadyGraduated y los errores replican al backend', async () => {
  const { api, admin } = mockApi();
  assert.equal((await api.post(CONFIRM, { enrollmentIds: [] }, admin)).data.code, 'VALIDATION_ERROR');
  assert.equal((await api.post(CONFIRM, { enrollmentIds: [9001, 9001] }, admin)).data.code, 'VALIDATION_ERROR');
  assert.equal((await api.post(CONFIRM.replace('/2/', '/1/'), { enrollmentIds: [9001] }, admin)).data.code, 'GRADUATION_PERIOD_NOT_ENDED');
  assert.equal((await api.post(CONFIRM, { enrollmentIds: [424242] }, admin)).data.code, 'ENROLLMENT_NOT_FOUND');
  const changed = await api.post(CONFIRM, { enrollmentIds: [9001, 9010] }, admin);
  assert.equal(changed.status, 409); assert.equal(changed.data.code, 'GRADUATION_CANDIDATES_CHANGED');
  const untouched = (await api.post<GraduationPreviewResponse>(PREVIEW, undefined, admin)).data;
  assert.equal(untouched.candidates.length, 6);
  const ok = await api.post<GraduationConfirmResponse>(CONFIRM, { enrollmentIds: [9001, 9005, 9006] }, admin);
  assert.deepEqual(ok.data.graduated.map(r => r.enrollmentId), [9001, 9005]);
  assert.deepEqual(ok.data.alreadyGraduated.map(r => r.enrollmentId), [9006]);
  assert.equal(ok.data.graduated[0].graduationDate, '2026-12-08'); assert.equal(ok.data.graduated[0].accessUntil, '2027-01-08');
  const again = await api.post<GraduationConfirmResponse>(CONFIRM, { enrollmentIds: [9001] }, admin);
  assert.deepEqual(again.data, { graduated: [], alreadyGraduated: [resultRow(9001, 7001)] });
  const after = (await api.post<GraduationPreviewResponse>(PREVIEW, undefined, admin)).data;
  assert.deepEqual(after.candidates.map(r => r.enrollmentId).sort(), [9002, 9003, 9004]);
});

test('MOCK: finalizar matrícula solo desde ACTIVA, sin code en sus errores y la vista previa la pasa a candidata', async () => {
  const { api, admin, secretary } = mockApi();
  const url = (student: number, enrollment: number) => `/v1/management/students/${student}/enrollments/${enrollment}/complete`;
  assert.equal((await api.patch(url(7010, 9010), undefined, secretary)).status, 403);
  const missing = await api.patch(url(7010, 424242), undefined, admin);
  assert.equal(missing.status, 404); assert.equal(missing.data.code, undefined);
  const foreign = await api.patch(url(7011, 9010), undefined, admin);
  assert.equal(foreign.status, 409); assert.equal(foreign.data.code, undefined);
  const done = await api.patch(url(7010, 9010), undefined, admin);
  assert.equal(done.status, 200); assert.equal(done.data.status, 'COMPLETED'); assert.equal(done.data.enrollmentId, 9010);
  const second = await api.patch(url(7010, 9010), undefined, admin);
  assert.equal(second.status, 409); assert.equal(second.data.code, undefined);
  assert.equal((await api.patch(url(7001, 9001), undefined, admin)).status, 409);
  const preview = (await api.post<GraduationPreviewResponse>(PREVIEW, undefined, admin)).data;
  assert.ok(preview.candidates.some(r => r.enrollmentId === 9010));
  assert.ok(!preview.excluded.some(r => r.enrollmentId === 9010));
  assert.ok(isAxiosError(axiosError(409)));
});
