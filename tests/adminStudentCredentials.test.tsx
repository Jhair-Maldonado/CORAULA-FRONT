import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act } from 'react-test-renderer';
import PerfilDelAlumno from '../feature/admin/vistas/(academico)/alumnos/perfilDelAlumno';
import { accountAssistanceService } from '../src/services/admin/accountAssistanceService';
import { studentsService } from '../src/services/admin/studentsService';
import type { GuardianSummaryResponse, StudentDetailResponse } from '../src/types/studentApi';
import { deferred, httpError, mount, roles, text } from './helpers/assistanceView';

const guardian = (patch: Partial<GuardianSummaryResponse> = {}): GuardianSummaryResponse => ({
  guardianId: 90, personId: 91, dni: '41000099', firstNames: 'Rosa', paternalLastName: 'Sintética', maternalLastName: null, phone: '900000199',
  relationship: 'MOTHER', primary: true, authorizedPickup: true, active: true, accountUserId: null, accountEmail: null, ...patch,
});
const detail = (patch: Partial<StudentDetailResponse> = {}): StudentDetailResponse => ({
  studentId: 1, personId: 1, studentCode: 'TEST-1', dni: '70000001', firstNames: 'Alumno', paternalLastName: 'Sintético',
  maternalLastName: null, birthDate: '2016-01-01', phone: '900000001', studentStatus: 'ACTIVE', enrollmentId: 10,
  enrollmentStatus: 'ACTIVE', academicPeriodId: 2, academicPeriodName: 'Periodo de prueba', sectionId: 3, sectionName: 'A', grade: 3,
  level: 'PRIMARY', enrollmentDate: '2026-02-20', guardians: [guardian()], ...patch,
});
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
const label = 'Reenviar credenciales al apoderado';

async function view(options: { student?: StudentDetailResponse; resend?: typeof accountAssistanceService.resendStudentCredentials }, role: Parameters<typeof mount>[1],
  run: (h: Parameters<Parameters<typeof mount>[2]>[0], calls: { resend: number[]; reads: number }) => Promise<void>) {
  const old = { get: studentsService.getById, resend: accountAssistanceService.resendStudentCredentials };
  const calls = { resend: [] as number[], reads: 0 };
  studentsService.getById = async () => { calls.reads++; return options.student ?? detail(); };
  accountAssistanceService.resendStudentCredentials = async id => { calls.resend.push(id); await (options.resend ?? (async () => undefined))(id); };
  try { await mount(<PerfilDelAlumno />, role, async h => { await flush(); await run(h, calls); }, { estudianteId: '1' }); }
  finally { studentsService.getById = old.get; accountAssistanceService.resendStudentCredentials = old.resend; }
}

test('the button is visible only to ADMINISTRADOR and only for an active student', async () => {
  for (const role of roles) {
    await view({}, role, async h => { assert.equal(!!h.button(label), role === 'ADMINISTRADOR', role); });
  }
  for (const studentStatus of ['SUSPENDED', 'DEACTIVATED', 'WITHDRAWN', 'GRADUATED'] as const) {
    await view({ student: detail({ studentStatus }) }, 'ADMINISTRADOR', async h => { assert.equal(h.button(label), undefined, studentStatus); });
  }
});

test('the confirmation names the primary guardian, warns about the old password and asks for no reason, email or password', async () => {
  const guardians = [guardian({ guardianId: 91, primary: false, firstNames: 'Luis', relationship: 'FATHER' }), guardian({ guardianId: 92, active: false, firstNames: 'Baja' }), guardian()];
  await view({ student: detail({ guardians }) }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label);
    const dialog = h.dialog()!;
    assert.ok(dialog);
    const content = text(dialog);
    assert.match(content, /apoderado principal: Rosa Sintética/);
    assert.doesNotMatch(content, /Luis|Baja/);
    assert.match(content, /contraseña anterior del alumno dejará de funcionar/);
    assert.equal(dialog.findAllByType('textarea').length + dialog.findAllByType('input').length + dialog.findAllByType('select').length, 0);
    assert.doesNotMatch(content, /@|Motivo/);
    assert.equal(calls.resend.length, 0);
    await h.click('Cancelar', dialog);
    assert.equal(h.dialog(), undefined);
    assert.equal(calls.resend.length, 0);
  });
});

test('confirming sends one POST per click burst, closes the dialog and shows the exact success text', async () => {
  const pending = deferred<void>();
  await view({ resend: () => pending.promise }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label);
    await h.submitDialog(); await h.submitDialog();
    assert.deepEqual(calls.resend, [1]);
    assert.match(h.text(), /Programando el envío/);
    await act(async () => { pending.resolve(); }); await flush();
    assert.equal(h.dialog(), undefined);
    assert.match(h.text(), /Se programó el envío de nuevas credenciales del alumno a su apoderado principal\. Las anteriores dejaron de funcionar\./);
    assert.equal(h.renderer.root.findAll(node => node.props.type === 'password').length, 0);
    // Mientras se muestra el aviso de éxito el botón queda deshabilitado: no se puede reenviar dos veces seguidas.
    assert.equal(h.button(label)!.props.disabled, true);
    assert.deepEqual(calls.resend, [1]);
  });
});

test('409 and 503 keep the dialog open with their own text and never show the backend message', async () => {
  const cases: [number, string, RegExp][] = [
    [409, 'PRIMARY_GUARDIAN_NOT_AVAILABLE', /El alumno no tiene un apoderado principal activo\. Regístralo o actívalo y vuelve a intentarlo\./],
    [409, 'PRIMARY_GUARDIAN_EMAIL_REQUIRED', /El apoderado principal no tiene una cuenta habilitada con un correo válido\. Corrige su correo antes de enviar las credenciales\./],
    [409, 'STUDENT_ACCOUNT_NOT_AVAILABLE', /El alumno no está activo o no tiene cuenta de acceso\./],
    [503, 'CREDENTIAL_DELIVERY_NOT_CONFIGURED', /El envío de credenciales por correo no está disponible\. No se cambió ninguna contraseña\. Contacta al equipo técnico\./],
    [503, 'CREDENTIAL_KEY_UNAVAILABLE', /El envío de credenciales por correo no está disponible/],
    [503, 'CREDENTIAL_CIPHER_FAILED', /El envío de credenciales por correo no está disponible/],
  ];
  for (const [status, code, pattern] of cases) {
    await view({ resend: async () => { throw httpError(status, code); } }, 'ADMINISTRADOR', async (h, calls) => {
      await h.click(label); await h.submitDialog(); await flush();
      assert.ok(h.dialog(), code);
      assert.match(h.text(), pattern, code);
      assert.doesNotMatch(h.text(), /PRIVATE/, code);
      assert.equal(calls.resend.length, 1);
      assert.equal(calls.reads, 1, 'no reload');
    });
  }
});

test('404 closes the dialog, reloads the profile and shows the not-found text; an uncertain outcome warns and does not retry', async () => {
  await view({ resend: async () => { throw httpError(404, 'STUDENT_NOT_FOUND'); } }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label); await h.submitDialog(); await flush();
    assert.equal(h.dialog(), undefined);
    assert.match(h.text(), /La cuenta o el alumno ya no existe\. Se actualizaron los datos\./);
    assert.equal(calls.reads, 2);
  });
  await view({ resend: async () => { throw httpError(); } }, 'ADMINISTRADOR', async (h, calls) => {
    await h.click(label); await h.submitDialog(); await flush();
    assert.ok(h.dialog());
    assert.match(h.text(), /No se pudo confirmar el envío\. Si lo repites, la contraseña enviada antes dejará de funcionar\./);
    assert.equal(calls.resend.length, 1);
  });
});

test('without an active primary guardian the dialog says so and the server decides', async () => {
  await view({ student: detail({ guardians: [guardian({ active: false })] }) }, 'ADMINISTRADOR', async h => {
    await h.click(label);
    assert.match(h.text(), /no muestra un apoderado principal activo/);
  });
});
