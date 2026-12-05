import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act } from 'react-test-renderer';
import VistaPersonal from '../feature/admin/vistas/(sistema)/personal/vistaPersonal';
import PerfilDelDocente from '../feature/admin/vistas/(academico)/docente/perfilDelDocente';
import { can } from '../src/config/permissions';
import {
  accountAssistanceErrorMessage, accountAssistanceReloads, accountAssistanceService, accountAssistanceSuccessMessage, assistanceReasonValidation,
  isUncertainAccountAssistance, maxAssistanceReasonLength,
} from '../src/services/admin/accountAssistanceService';
import { staffAccountsService } from '../src/services/admin/staffAccountsService';
import { teachersService } from '../src/services/admin/teachersService';
import { sectionsService } from '../src/services/admin/sectionsService';
import type { StaffAccountSummary } from '../src/types/staffAccountApi';
import type { TeacherDetailResponse } from '../src/types/teacherApi';
import { deferred, httpError, mount, roles, withAdapter } from './helpers/assistanceView';

const staff = (overrides: Partial<StaffAccountSummary> = {}): StaffAccountSummary => ({
  userId: 30, personId: 3, dni: '00000030', fullName: 'Secretaria Sintética', email: 'secretaria@example.com', active: true, ...overrides,
});
const disabled = staff({ userId: 32, fullName: 'Cuenta Deshabilitada', email: 'baja@example.com', active: false });
const teacherDetail = (accountActive = true): TeacherDetailResponse => ({
  id: 7, dni: '00000007', firstNames: 'Docente', paternalLastName: 'Sintético', maternalLastName: null, fullName: 'Docente Sintético',
  phone: null, specialty: null, active: true, assignments: [], account: { userId: 70, email: 'docente.prueba@example.com', active: accountActive },
});
const reason = '  Cuenta bloqueada por intentos fallidos  ';

// ---- Service ----

test('the three actions are ADMINISTRADOR only in the permission catalog', () => {
  for (const action of ['account.unlock', 'account.passwordReset', 'student.credentials.resend'] as const) {
    for (const role of roles) assert.equal(can(role, action), role === 'ADMINISTRADOR', `${role} ${action}`);
  }
});

test('unlock and reset post only the trimmed reason and require 204 / 202; resend has no body and requires 202', async () => {
  let reply = { status: 204 as number, data: undefined as unknown };
  await withAdapter(() => reply, async calls => {
    await accountAssistanceService.unlock(30, reason);
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/v1/management/accounts/30/unlock');
    assert.deepEqual(JSON.parse(calls[0].data!), { reason: 'Cuenta bloqueada por intentos fallidos' });
    reply = { status: 200, data: { ok: true } };
    await assert.rejects(accountAssistanceService.unlock(30, reason));
    reply = { status: 202, data: undefined };
    await accountAssistanceService.resetPassword(30, reason);
    assert.equal(calls[2].url, '/v1/management/accounts/30/password-reset');
    assert.deepEqual(JSON.parse(calls[2].data!), { reason: 'Cuenta bloqueada por intentos fallidos' });
    reply = { status: 204, data: undefined };
    await assert.rejects(accountAssistanceService.resetPassword(30, reason));
    reply = { status: 202, data: undefined };
    await accountAssistanceService.resendStudentCredentials(57);
    assert.equal(calls[4].url, '/v1/management/students/57/credentials/resend');
    assert.equal(calls[4].data, undefined);
    reply = { status: 200, data: undefined };
    await assert.rejects(accountAssistanceService.resendStudentCredentials(57));
  });
});

test('an invalid id or reason never reaches the network', async () => {
  await withAdapter(() => ({ status: 204 }), async calls => {
    for (const id of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      await assert.rejects(accountAssistanceService.unlock(id, reason), String(id));
      await assert.rejects(accountAssistanceService.resetPassword(id, reason), String(id));
      await assert.rejects(accountAssistanceService.resendStudentCredentials(id), String(id));
    }
    for (const bad of ['', '   ', 'x'.repeat(maxAssistanceReasonLength + 1)]) {
      await assert.rejects(accountAssistanceService.unlock(30, bad), bad.length + ' unlock');
      await assert.rejects(accountAssistanceService.resetPassword(30, bad), bad.length + ' reset');
    }
    assert.equal(calls.length, 0);
  });
});

test('reason validation accepts 1..1000 characters after trimming', () => {
  assert.equal(assistanceReasonValidation('x'), null);
  assert.equal(assistanceReasonValidation(` ${'x'.repeat(1000)} `), null);
  assert.match(assistanceReasonValidation('  ') ?? '', /Indica el motivo/);
  assert.match(assistanceReasonValidation('x'.repeat(1001)) ?? '', /1000 caracteres/);
});

test('every contract code maps to its Spanish text; the backend message is never shown', () => {
  const expected: [number, string, 'unlock' | 'reset' | 'resend', RegExp][] = [
    [400, 'VALIDATION_ERROR', 'unlock', /Indica el motivo \(obligatorio, hasta 1000 caracteres\)\./],
    [404, 'ACCOUNT_NOT_FOUND', 'reset', /La cuenta o el alumno ya no existe\. Se actualizaron los datos\./],
    [404, 'STUDENT_NOT_FOUND', 'resend', /La cuenta o el alumno ya no existe\. Se actualizaron los datos\./],
    [409, 'ACCOUNT_DISABLED', 'unlock', /La cuenta está deshabilitada\. Habilítala antes de continuar\./],
    [409, 'STUDENT_ACCOUNT_NOT_AVAILABLE', 'resend', /El alumno no está activo o no tiene cuenta de acceso\./],
    [409, 'PRIMARY_GUARDIAN_NOT_AVAILABLE', 'resend', /El alumno no tiene un apoderado principal activo\. Regístralo o actívalo y vuelve a intentarlo\./],
    [409, 'PRIMARY_GUARDIAN_EMAIL_REQUIRED', 'resend', /El apoderado principal no tiene una cuenta habilitada con un correo válido\. Corrige su correo antes de enviar las credenciales\./],
    [409, 'ACCOUNT_EMAIL_REQUIRED', 'reset', /La cuenta no tiene un correo válido para recibir la contraseña temporal\./],
    [503, 'CREDENTIAL_DELIVERY_NOT_CONFIGURED', 'reset', /El envío de credenciales por correo no está disponible\. No se cambió ninguna contraseña\. Contacta al equipo técnico\./],
    [503, 'CREDENTIAL_KEY_UNAVAILABLE', 'resend', /El envío de credenciales por correo no está disponible/],
    [503, 'CREDENTIAL_CIPHER_FAILED', 'reset', /El envío de credenciales por correo no está disponible/],
  ];
  for (const [status, code, kind, pattern] of expected) {
    const message = accountAssistanceErrorMessage(httpError(status, code), kind);
    assert.match(message, pattern, code);
    assert.doesNotMatch(message, /PRIVATE/, code);
    assert.equal(isUncertainAccountAssistance(httpError(status, code)), false, code);
  }
  // A code with a status outside its contract is ignored and the HTTP text wins.
  assert.doesNotMatch(accountAssistanceErrorMessage(httpError(409, 'CREDENTIAL_KEY_UNAVAILABLE'), 'reset'), /envío de credenciales/);
  assert.match(accountAssistanceErrorMessage(httpError(400), 'unlock'), /Indica el motivo/);
  assert.match(accountAssistanceErrorMessage(httpError(403), 'reset'), /No tienes permiso para esta acción/);
  assert.match(accountAssistanceErrorMessage(httpError(401), 'reset'), /sesión expiró/);
  assert.match(accountAssistanceErrorMessage(httpError(409), 'reset'), /No se pudo completar la acción/);
});

test('without response or with a 5xx without code the outcome is uncertain; a 503 with a known code is not', () => {
  for (const error of [httpError(), httpError(500), httpError(502), httpError(503), new Error('mismatch')]) {
    assert.equal(isUncertainAccountAssistance(error), true);
    assert.match(accountAssistanceErrorMessage(error, 'reset'), /No se pudo confirmar el envío\. Si lo repites, la contraseña enviada antes dejará de funcionar\./);
    assert.doesNotMatch(accountAssistanceErrorMessage(error, 'reset'), /PRIVATE/);
  }
  assert.match(accountAssistanceErrorMessage(httpError(), 'unlock'), /No se pudo confirmar el desbloqueo/);
  assert.equal(isUncertainAccountAssistance(httpError(503, 'CREDENTIAL_CIPHER_FAILED')), false);
});

test('404 and a disabled account ask for a reload; other errors do not', () => {
  assert.equal(accountAssistanceReloads(httpError(404, 'ACCOUNT_NOT_FOUND')), true);
  assert.equal(accountAssistanceReloads(httpError(404)), true);
  assert.equal(accountAssistanceReloads(httpError(409, 'ACCOUNT_DISABLED')), true);
  for (const error of [httpError(400, 'VALIDATION_ERROR'), httpError(403), httpError(409, 'ACCOUNT_EMAIL_REQUIRED'), httpError(503, 'CREDENTIAL_KEY_UNAVAILABLE'), httpError()]) {
    assert.equal(accountAssistanceReloads(error), false);
  }
});

test('success texts name the account email only for the reset and never carry a password', () => {
  assert.equal(accountAssistanceSuccessMessage('unlock'), 'Cuenta desbloqueada. Se cerraron sus sesiones abiertas.');
  assert.equal(accountAssistanceSuccessMessage('reset', 'secretaria@example.com'),
    'Se programó el envío de una contraseña temporal a secretaria@example.com. Deberá cambiarla al ingresar.');
  assert.equal(accountAssistanceSuccessMessage('resend'), 'Se programó el envío de nuevas credenciales del alumno a su apoderado principal. Las anteriores dejaron de funcionar.');
});

// ---- Views ----

type Calls = { unlock: [number, string][]; reset: [number, string][]; list: number };

async function withStaff(options: { unlock?: typeof accountAssistanceService.unlock; reset?: typeof accountAssistanceService.resetPassword }, run: (calls: Calls) => Promise<void>) {
  const old = { list: staffAccountsService.list, unlock: accountAssistanceService.unlock, reset: accountAssistanceService.resetPassword };
  const calls: Calls = { unlock: [], reset: [], list: 0 };
  staffAccountsService.list = async () => { calls.list++; return [staff(), disabled]; };
  accountAssistanceService.unlock = async (id, why) => { calls.unlock.push([id, why]); await (options.unlock ?? (async () => undefined))(id, why); };
  accountAssistanceService.resetPassword = async (id, why) => { calls.reset.push([id, why]); await (options.reset ?? (async () => undefined))(id, why); };
  try { await run(calls); } finally { staffAccountsService.list = old.list; accountAssistanceService.unlock = old.unlock; accountAssistanceService.resetPassword = old.reset; }
}

const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });

test('Personal: only ADMINISTRADOR sees Desbloquear and Restablecer, and only on enabled accounts', async () => {
  for (const role of roles) {
    await withStaff({}, async () => {
      await mount(<VistaPersonal />, role, async h => {
        await flush();
        const unlocks = h.renderer.root.findAllByType('button').filter(node => node.props['aria-label']?.startsWith('Desbloquear:'));
        const resets = h.renderer.root.findAllByType('button').filter(node => node.props['aria-label']?.startsWith('Restablecer contraseña:'));
        if (role === 'ADMINISTRADOR') {
          assert.deepEqual(unlocks.map(node => node.props['aria-label']), ['Desbloquear: secretaria@example.com']);
          assert.deepEqual(resets.map(node => node.props['aria-label']), ['Restablecer contraseña: secretaria@example.com']);
        } else {
          assert.equal(unlocks.length + resets.length, 0, role);
          assert.doesNotMatch(h.text(), /Desbloquear|Restablecer/, role);
        }
      });
    });
  }
});

test('Personal: the dialog requires a reason (1..1000), warns about the effects and never asks for a password', async () => {
  await withStaff({}, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Desbloquear', h.renderer.root);
      const dialog = h.dialog()!;
      assert.ok(dialog);
      assert.match(h.text(), /Secretaria Sintética/);
      assert.match(h.text(), /secretaria@example\.com/);
      assert.match(h.text(), /aunque no estuviera bloqueada/);
      assert.match(h.text(), /\(0\/1000\)/);
      await h.submitDialog();
      assert.match(h.text(), /Indica el motivo \(obligatorio, hasta 1000 caracteres\)\./);
      assert.equal(calls.unlock.length, 0);
      await h.change('Motivo', 'x'.repeat(1001));
      await h.submitDialog();
      assert.match(h.text(), /no puede superar los 1000 caracteres/);
      assert.equal(calls.unlock.length, 0);
      await h.change('Motivo', '   ');
      await h.submitDialog();
      assert.equal(calls.unlock.length, 0);
      await h.change('Motivo', 'Abc');
      assert.match(h.text(), /\(3\/1000\)/);
      for (const input of h.renderer.root.findAllByType('input')) assert.notEqual(input.props.type, 'password');
      assert.equal(h.dialog()!.findAllByType('input').length, 0);
    });
  });
});

test('Personal: unlock sends the trimmed reason once, closes the dialog and confirms with the exact text', async () => {
  const pending = deferred<void>();
  await withStaff({ unlock: () => pending.promise }, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Desbloquear');
      await h.change('Motivo', reason);
      await h.submitDialog(); await h.submitDialog();
      assert.deepEqual(calls.unlock, [[30, 'Cuenta bloqueada por intentos fallidos']]);
      assert.match(h.text(), /Desbloqueando la cuenta/);
      await act(async () => { pending.resolve(); }); await flush();
      assert.equal(h.dialog(), undefined);
      assert.match(h.text(), /Cuenta desbloqueada\. Se cerraron sus sesiones abiertas\./);
    });
  });
});

test('Personal: reset confirms with the account email and no password anywhere in the DOM', async () => {
  await withStaff({}, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Restablecer contraseña');
      assert.match(h.text(), /contraseña temporal al correo de la cuenta/);
      await h.change('Motivo', 'Olvidó su contraseña');
      await h.submitDialog(); await flush();
      assert.deepEqual(calls.reset, [[30, 'Olvidó su contraseña']]);
      assert.match(h.text(), /Se programó el envío de una contraseña temporal a secretaria@example\.com\. Deberá cambiarla al ingresar\./);
      assert.equal(h.renderer.root.findAll(node => node.props.type === 'password').length, 0);
      assert.doesNotMatch(h.text(), /PRIVATE/);
    });
  });
});

test('Personal: a 404 closes the dialog, reloads the list and shows the text; a 409 keeps the dialog open', async () => {
  const notFound = httpError(404, 'ACCOUNT_NOT_FOUND');
  await withStaff({ unlock: async () => { throw notFound; } }, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Desbloquear'); await h.change('Motivo', 'Caso'); await h.submitDialog(); await flush();
      assert.equal(h.dialog(), undefined);
      assert.match(h.text(), /La cuenta o el alumno ya no existe\. Se actualizaron los datos\./);
      assert.doesNotMatch(h.text(), /PRIVATE/);
      assert.equal(calls.list, 2);
    });
  });
  const emailRequired = httpError(409, 'ACCOUNT_EMAIL_REQUIRED');
  await withStaff({ reset: async () => { throw emailRequired; } }, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Restablecer contraseña'); await h.change('Motivo', 'Caso'); await h.submitDialog(); await flush();
      assert.ok(h.dialog(), 'the dialog stays open');
      assert.match(h.text(), /La cuenta no tiene un correo válido para recibir la contraseña temporal\./);
      assert.equal(calls.list, 1);
    });
  });
});

test('Personal: an uncertain outcome keeps the dialog with the warning and never retries on its own', async () => {
  await withStaff({ reset: async () => { throw httpError(); } }, async calls => {
    await mount(<VistaPersonal />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Restablecer contraseña'); await h.change('Motivo', 'Caso'); await h.submitDialog(); await flush();
      assert.match(h.text(), /No se pudo confirmar el envío\. Si lo repites, la contraseña enviada antes dejará de funcionar\./);
      assert.equal(calls.reset.length, 1);
    });
  });
});

test('teacher profile: Desbloquear and Restablecer appear for ADMINISTRADOR only, with the enabled account', async () => {
  const old = { get: teachersService.getById, sections: sectionsService.list, unlock: accountAssistanceService.unlock, reset: accountAssistanceService.resetPassword };
  const calls: [string, number, string][] = [];
  sectionsService.list = async () => [];
  accountAssistanceService.unlock = async (id, why) => { calls.push(['unlock', id, why]); };
  accountAssistanceService.resetPassword = async (id, why) => { calls.push(['reset', id, why]); };
  try {
    for (const role of roles) {
      teachersService.getById = async () => teacherDetail();
      await mount(<PerfilDelDocente />, role, async h => {
        await flush();
        assert.equal(!!h.button('Desbloquear'), role === 'ADMINISTRADOR', role);
        assert.equal(!!h.button('Restablecer contraseña'), role === 'ADMINISTRADOR', role);
      });
    }
    teachersService.getById = async () => teacherDetail(false);
    await mount(<PerfilDelDocente />, 'ADMINISTRADOR', async h => {
      await flush();
      assert.equal(h.button('Desbloquear'), undefined);
      assert.equal(h.button('Restablecer contraseña'), undefined);
    });
    teachersService.getById = async () => teacherDetail();
    await mount(<PerfilDelDocente />, 'ADMINISTRADOR', async h => {
      await flush();
      await h.click('Restablecer contraseña');
      await h.change('Motivo', 'Docente sin acceso');
      await h.submitDialog(); await flush();
      assert.deepEqual(calls, [['reset', 70, 'Docente sin acceso']]);
      assert.match(h.text(), /contraseña temporal a docente\.prueba@example\.com/);
    });
  } finally {
    teachersService.getById = old.get; sectionsService.list = old.sections; accountAssistanceService.unlock = old.unlock; accountAssistanceService.resetPassword = old.reset;
  }
});
