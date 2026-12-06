import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act } from 'react-test-renderer';
import PerfilDelAlumno from '../feature/admin/vistas/(academico)/alumnos/perfilDelAlumno';
import { toAdminStudentDetail, toGuardianSummary } from '../src/adapters/studentAdapter';
import { accountAssistanceService } from '../src/services/admin/accountAssistanceService';
import { studentsService } from '../src/services/admin/studentsService';
import type { GuardianSummaryResponse, StudentDetailResponse } from '../src/types/studentApi';
import { deferred, httpError, mount, roles } from './helpers/assistanceView';

// Restablecer la contraseña del apoderado desde el perfil del alumno (BACK PR #192): datos ficticios, sin red.
const guardian = (patch: Partial<GuardianSummaryResponse> = {}): GuardianSummaryResponse => ({
  guardianId: 90, personId: 91, dni: '41000099', firstNames: 'Rosa', paternalLastName: 'Sintética', maternalLastName: null, phone: '900000199',
  relationship: 'MOTHER', primary: true, authorizedPickup: true, active: true, accountUserId: 77, accountEmail: 'apoderado@demo.local', ...patch,
});
const detail = (guardians: GuardianSummaryResponse[] = [guardian()]): StudentDetailResponse => ({
  studentId: 1, personId: 1, studentCode: 'TEST-1', dni: '70000001', firstNames: 'Alumno', paternalLastName: 'Sintético',
  maternalLastName: null, birthDate: '2016-01-01', phone: '900000001', studentStatus: 'ACTIVE', enrollmentId: 10,
  enrollmentStatus: 'ACTIVE', academicPeriodId: 2, academicPeriodName: 'Periodo de prueba', sectionId: 3, sectionName: 'A', grade: 3,
  level: 'PRIMARY', enrollmentDate: '2026-02-20', guardians,
});
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
const label = 'Restablecer contraseña';
type Call = { id: number; reason: string };

async function view(options: { guardians?: GuardianSummaryResponse[]; reset?: (id: number, reason: string) => Promise<void> }, role: Parameters<typeof mount>[1],
  run: (h: Parameters<Parameters<typeof mount>[2]>[0], calls: { reset: Call[]; reads: number }) => Promise<void>) {
  const old = { get: studentsService.getById, reset: accountAssistanceService.resetPassword };
  const calls = { reset: [] as Call[], reads: 0 };
  studentsService.getById = async () => { calls.reads++; return detail(options.guardians); };
  accountAssistanceService.resetPassword = async (id, reason) => { calls.reset.push({ id, reason }); await (options.reset ?? (async () => undefined))(id, reason); };
  try { await mount(<PerfilDelAlumno />, role, async h => { await flush(); await run(h, calls); }, { estudianteId: '1' }); }
  finally { studentsService.getById = old.get; accountAssistanceService.resetPassword = old.reset; }
}

test('the button is visible only to ADMINISTRADOR when the active guardian has an account', async () => {
  for (const role of roles) {
    await view({}, role, async h => { assert.equal(!!h.button(label), role === 'ADMINISTRADOR', role); });
  }
});

test('the button is hidden without an account (null userId or email) and for an inactive guardian', async () => {
  const cases = [guardian({ accountUserId: null }), guardian({ accountEmail: null }), guardian({ accountUserId: null, accountEmail: null }), guardian({ active: false })];
  for (const item of cases) {
    await view({ guardians: [item] }, 'ADMINISTRADOR', async h => { assert.equal(h.button(label), undefined, JSON.stringify(item)); });
  }
});

test('only the guardians with an account get a button', async () => {
  await view({ guardians: [guardian(), guardian({ guardianId: 91, primary: false, accountUserId: null, accountEmail: null })] }, 'ADMINISTRADOR', async h => {
    assert.equal(h.renderer.root.findAllByType('button').filter(node => node.children.includes(label)).length, 1);
  });
});

test('the reason is required and the call carries the userId and the trimmed reason', async () => {
  const pending = deferred<void>();
  await view({ reset: () => pending.promise }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label);
    assert.match(h.text(), /apoderado@demo\.local/);
    await h.submitDialog();
    assert.equal(calls.reset.length, 0);
    assert.match(h.text(), /Indica el motivo/);
    await h.change('Motivo', '  Olvidó su contraseña  ');
    await h.submitDialog(); await h.submitDialog();
    assert.deepEqual(calls.reset, [{ id: 77, reason: 'Olvidó su contraseña' }]);
    await act(async () => { pending.resolve(); }); await flush();
  });
});

test('success closes the dialog and shows the email, never a password', async () => {
  const pending = deferred<void>();
  await view({ reset: () => pending.promise }, 'ADMINISTRADOR', async h => {
    await h.click(label); await h.change('Motivo', 'Solicitud del apoderado'); await h.submitDialog();
    assert.match(h.text(), /Programando el envío/);
    await act(async () => { pending.resolve(); }); await flush();
    assert.equal(h.dialog(), undefined);
    assert.match(h.text(), /Se programó el envío de una contraseña temporal a apoderado@demo\.local\./);
    assert.equal(h.renderer.root.findAll(node => node.props.type === 'password').length, 0);
  });
});

test('409 ACCOUNT_DISABLED shows the sanitized message, closes the dialog and reloads the profile', async () => {
  await view({ reset: async () => { throw httpError(409, 'ACCOUNT_DISABLED'); } }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label); await h.change('Motivo', 'Solicitud'); await h.submitDialog(); await flush();
    assert.equal(h.dialog(), undefined);
    assert.match(h.text(), /La cuenta está deshabilitada\. Habilítala antes de continuar\./);
    assert.doesNotMatch(h.text(), /PRIVATE DETAIL/);
    assert.equal(calls.reads, 2);
  });
});

test('a failure without a reload keeps the dialog open with a sanitized text', async () => {
  await view({ reset: async () => { throw httpError(409, 'ACCOUNT_EMAIL_REQUIRED'); } }, 'ADMINISTRADOR', async h => {
    await h.click(label); await h.change('Motivo', 'Solicitud'); await h.submitDialog(); await flush();
    assert.ok(h.dialog());
    assert.match(h.text(), /La cuenta no tiene un correo válido/);
    assert.doesNotMatch(h.text(), /PRIVATE DETAIL/);
  });
});

test('the adapter reads valid account fields and treats absent, null or invalid ones as null', () => {
  const raw = (patch: Record<string, unknown>) => ({ ...guardian(), ...patch }) as GuardianSummaryResponse;
  const { accountUserId: _a, accountEmail: _e, ...legacy } = guardian();
  assert.deepEqual(toGuardianSummary(guardian()), guardian());
  const absent = toGuardianSummary(legacy as GuardianSummaryResponse);
  assert.equal(absent.accountUserId, null);
  assert.equal(absent.accountEmail, null);
  assert.deepEqual(toGuardianSummary(raw({ accountUserId: null, accountEmail: null })).accountUserId, null);
  for (const bad of [0, -3, 1.5, '77', Number.NaN, {}]) assert.equal(toGuardianSummary(raw({ accountUserId: bad })).accountUserId, null, String(bad));
  for (const bad of ['', '   ', 5, {}]) assert.equal(toGuardianSummary(raw({ accountEmail: bad })).accountEmail, null, String(bad));
  const adapted = toAdminStudentDetail(detail([legacy as GuardianSummaryResponse, guardian()]));
  assert.deepEqual(adapted.guardians.map(g => [g.accountUserId, g.accountEmail]), [[null, null], [77, 'apoderado@demo.local']]);
});
