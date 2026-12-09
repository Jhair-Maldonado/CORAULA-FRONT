import test, { mock } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import React from 'react';
import { AxiosError, type AxiosResponse } from 'axios';
import { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import AceptacionPolitica from '../feature/login/politica/aceptacionPolitica';
import CambioContrasena from '../feature/login/password/cambioContrasena';
import { AuthGuard } from '../src/components/AuthGuard';
import { GuestGuard } from '../src/components/GuestGuard';
import { PasswordChangeGate } from '../src/components/PasswordChangeGate';
import { UsagePolicyGate } from '../src/components/UsagePolicyGate';
import { findPolicyDocument, toUsagePolicyErrorView } from '../src/adapters/usagePolicyAdapter';
import { POLITICA_USO, type CatalogoPolitica } from '../src/content/politicaUso';
import httpClient, { UNAUTHORIZED_EVENT, USAGE_POLICY_REQUIRED_EVENT } from '../src/services/httpClient';
import { API_TIMEOUT } from '../src/config/appConfig';
import {
  USAGE_POLICY_ACCEPTANCE_PATH, USAGE_POLICY_STATUS_PATH, UsagePolicyValidationError, usagePolicyService,
} from '../src/services/usagePolicyService';
import { sha256Hex } from '../src/utils/sha256';
import { postLoginPath, USAGE_POLICY_ROUTE } from '../src/utils/authRoutes';
import { USAGE_POLICY_STORAGE_KEY } from '../src/contexts/AuthContext';
import { httpError, okResponse, withAuth, type AuthRun } from './helpers/authHarness';
import type { BackendRole } from '../src/types';

// FRONT #200 (RFC-027): aceptación obligatoria de la política de uso del personal. Sin red; datos y documento sintéticos.
const SUB = 'personal.test@coraula.local';

function jwt(role: BackendRole, options: { sub?: string; passwordChangeRequired?: boolean; salt?: string } = {}): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims: Record<string, unknown> = { sub: options.sub ?? SUB, role, exp: Math.floor(Date.now() / 1000) + 3600, ...(options.salt ? { jti: options.salt } : {}) };
  if (options.passwordChangeRequired !== undefined) claims.passwordChangeRequired = options.passwordChangeRequired;
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.test-signature`;
}

/** Pendiente persistido: el `sub` (correo) se guarda como hash, nunca en claro. */
const pending = (version = 'v-test', sub = SUB) => ({ [USAGE_POLICY_STORAGE_KEY]: JSON.stringify({ subHash: sha256Hex(sub), version }) });

/** Documento de prueba inyectado: el catálogo de producción nunca lleva contenido ficticio. */
const TEST_CATALOG: CatalogoPolitica = {
  'v-test': {
    titulo: 'Documento de prueba',
    subtitulo: 'Versión de prueba · Vigencia sintética',
    secciones: [
      { titulo: 'Sección uno', bloques: [{ tipo: 'parrafo', texto: 'Párrafo sintético.' }, { tipo: 'lista', items: ['Ítem A', 'Ítem B'] }] },
    ],
  },
};

function text(node: ReactTestInstance): string {
  return node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');
}
const buttons = (r: ReactTestRenderer) => r.root.findAll(n => n.type === 'button');
const buttonLabeled = (r: ReactTestRenderer, label: string) => buttons(r).find(b => text(b) === label);
const checkbox = (r: ReactTestRenderer) => r.root.findByProps({ id: 'politica-acepto' });
const submitButton = (r: ReactTestRenderer) => r.root.findByProps({ type: 'submit' });
const alerts = (r: ReactTestRenderer) => r.root.findAll(n => n.type === 'div' && n.props.role === 'alert');
const shown = (r: ReactTestRenderer, needle: string) => text(r.root).includes(needle);

function policyPage(catalog: CatalogoPolitica = TEST_CATALOG) {
  return <UsagePolicyGate><AceptacionPolitica catalog={catalog} /></UsagePolicyGate>;
}
const Portal = () => <p>contenido-del-portal</p>;
/** Portal que cuenta cuántas veces se renderiza: con la política pendiente no debe montarse ni un instante (sin flash). */
const portalRenders: number[] = [];
const CountingPortal = () => { portalRenders.push(1); return <p>contenido-del-portal</p>; };
const gated = (children: React.ReactNode) => <PasswordChangeGate><UsagePolicyGate>{children}</UsagePolicyGate></PasswordChangeGate>;

const axiosFailure = (status: number, data: unknown = {}) =>
  new AxiosError('fallo sintético', 'ERR_TEST', undefined, undefined, { status, data, headers: {}, statusText: 'X', config: {} } as AxiosResponse);

async function tick(r: AuthRun) { await r.settle(); }
async function check(r: ReactTestRenderer, value = true) { await act(async () => { checkbox(r).props.onChange({ target: { checked: value } }); }); }
async function submit(r: ReactTestRenderer) { await act(async () => { await r.root.findByType('form').props.onSubmit({ preventDefault() {} }); }); }

const OK_ACCEPTANCE = (config: Parameters<NonNullable<Parameters<typeof withAuth>[0]['adapter']>>[0]) =>
  okResponse(config, { version: 'v-test', acceptedAt: '2026-12-08T15:00:00Z' });

// ── Catálogo oficial ─────────────────────────────────────────────────────

test('el catálogo real tiene v1 con 9 secciones, sus encabezados exactos y la lista de 5 ítems de la sección 5', () => {
  const v1 = findPolicyDocument('v1');
  assert.ok(v1);
  assert.equal(v1.titulo, 'Política de uso aceptable del sistema CORAULA — Personal de la I.E.P. Sagrado Corazón');
  assert.equal(v1.subtitulo, 'Versión v1 · Vigente desde el 08/12/2026');
  assert.deepEqual(v1.secciones.map(s => s.titulo), [
    '1. Alcance', '2. Cuenta personal e intransferible', '3. Protección de datos personales', '4. Registro y auditoría',
    '5. Mensajería supervisada', '6. Integridad académica', '7. Seguridad', '8. Incumplimiento', '9. Cambios',
  ]);
  const mensajeria = POLITICA_USO.v1.secciones[4];
  assert.equal(mensajeria.bloques.length, 2);
  assert.deepEqual(mensajeria.bloques[0], { tipo: 'parrafo', texto: 'La mensajería es un canal institucional:' });
  const lista = mensajeria.bloques[1];
  assert.equal(lista.tipo, 'lista');
  assert.equal(lista.tipo === 'lista' && lista.items.length, 5);
  assert.equal(lista.tipo === 'lista' && lista.items[0], 'Se usa de lunes a viernes, de 8:00 a 18:00, sin archivos adjuntos.');
  assert.ok(v1.secciones.filter((_, i) => i !== 4).every(s => s.bloques.length === 1 && s.bloques[0].tipo === 'parrafo'));
  assert.match(JSON.stringify(v1), /Ley N\.º 29733/);
});

// ── Adapter y servicio ───────────────────────────────────────────────────

test('findPolicyDocument devuelve el documento conocido y null para versiones sin texto o claves heredadas', () => {
  assert.equal(findPolicyDocument('v-test', TEST_CATALOG), TEST_CATALOG['v-test']);
  for (const version of ['v2', '', null, undefined, 'constructor', '__proto__', 'toString']) {
    assert.equal(findPolicyDocument(version, TEST_CATALOG), null, String(version));
  }
});

test('toUsagePolicyErrorView traduce cada error sin repetir el texto del servidor', () => {
  const view = (error: unknown) => toUsagePolicyErrorView(error);
  assert.deepEqual([view(new Error('x')).kind, view(new Error('x')).retry], ['network', true]);
  assert.deepEqual([view(axiosFailure(503, { message: 'detalle interno' })).kind, view(axiosFailure(503)).retry], ['server', true]);
  const mismatch = view(axiosFailure(409, { error: 'Conflict', message: 'texto del servidor', code: 'USAGE_POLICY_VERSION_MISMATCH' }));
  assert.equal(mismatch.kind, 'versionMismatch');
  assert.equal(mismatch.message, 'La política se actualizó. Vuelve a iniciar sesión para revisar la versión vigente.');
  assert.equal(mismatch.retry, false);
  assert.equal(view(axiosFailure(409, { message: 'otro conflicto' })).kind, 'unknown');
  assert.equal(view(axiosFailure(409, { code: 'OTRO' })).kind, 'unknown');
  const forbidden = view(axiosFailure(403, { message: 'Acceso denegado por el servidor' }));
  assert.equal(forbidden.message, 'Tu cuenta no puede aceptar la política. Comunícate con la Dirección.');
  assert.equal(forbidden.terminal, true);
  const passwordRequired = view(axiosFailure(403, { code: 'PASSWORD_CHANGE_REQUIRED', message: 'x' }));
  assert.deepEqual([passwordRequired.kind, passwordRequired.message], ['passwordChange', null]);
  assert.equal(view(axiosFailure(401)).kind, 'unauthorized');
  assert.equal(view(axiosFailure(400, { message: 'versión inválida' })).kind, 'invalid');
  assert.equal(view(new UsagePolicyValidationError('x')).kind, 'invalid');
  for (const error of [new Error('x'), axiosFailure(500, { message: 'secreto' }), axiosFailure(409, { message: 'secreto' }), axiosFailure(403, { message: 'secreto' })]) {
    assert.doesNotMatch(view(error).message ?? '', /secreto/);
  }
});

test('usagePolicyService.accept valida sin red y envía POST con {version}', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, adapter: async config => okResponse(config, { version: 'v1', acceptedAt: '2026-12-08T15:00:00Z' }) }, async run => {
    for (const version of ['', 'x'.repeat(65), undefined as unknown as string]) {
      await assert.rejects(usagePolicyService.accept(version), UsagePolicyValidationError);
    }
    assert.equal(run.requests.length, 0);
    const response = await usagePolicyService.accept('x'.repeat(64));
    assert.equal(response.version, 'v1');
    assert.deepEqual(run.requests.map(r => [r.method, r.url]), [['POST', USAGE_POLICY_ACCEPTANCE_PATH]]);
  });
  assert.equal(USAGE_POLICY_ACCEPTANCE_PATH, '/v1/me/usage-policy/acceptance');
});

test('postLoginPath: contraseña, luego política, luego portal', () => {
  assert.equal(postLoginPath('DOCENTE', true, true), '/cambiar-contrasena');
  assert.equal(postLoginPath('DOCENTE', false, true), USAGE_POLICY_ROUTE);
  assert.equal(postLoginPath('DOCENTE', false, false), '/docente');
  assert.equal(postLoginPath('DOCENTE', false), '/docente');
});

// ── Pantalla ─────────────────────────────────────────────────────────────

test('la pantalla muestra el documento inyectado, con la casilla desmarcada y el botón deshabilitado', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage() }, async r => {
    const root = r.renderer.root;
    assert.equal(root.findByType('h1').children.join(''), 'Política de uso');
    assert.equal(root.findByProps({ id: 'politica-titulo' }).children.join(''), 'Documento de prueba');
    assert.ok(shown(r.renderer, 'Versión de prueba · Vigencia sintética'));
    assert.ok(shown(r.renderer, 'Párrafo sintético.'));
    assert.deepEqual(root.findAllByType('li').map(li => text(li)), ['Ítem A', 'Ítem B']);
    const region = root.find(n => n.props.role === 'region');
    assert.equal(region.props.tabIndex, 0);
    assert.equal(region.props['aria-labelledby'], 'politica-titulo');
    assert.equal(checkbox(r.renderer).props.checked, false);
    assert.equal(checkbox(r.renderer).props['aria-describedby'], 'politica-acepto-ayuda');
    assert.equal(root.findByType('label').children.join(''), 'He leído y acepto');
    assert.equal(submitButton(r.renderer).props.disabled, true);
    assert.equal(text(submitButton(r.renderer)), 'Aceptar y continuar');
    assert.ok(buttonLabeled(r.renderer, 'Cerrar sesión'));
    assert.equal(r.requests.length, 0);
    await check(r.renderer);
    assert.equal(submitButton(r.renderer).props.disabled, false);
  });
});

test('200: registra la versión, borra el pendiente y navega al portal', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(), adapter: async c => OK_ACCEPTANCE(c) }, async r => {
    await check(r.renderer);
    await submit(r.renderer);
    await tick(r);
    assert.equal(r.requests.length, 1);
    assert.equal(r.requests[0].method, 'POST');
    assert.equal(r.requests[0].url, '/v1/me/usage-policy/acceptance');
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().usagePolicyPending, null);
    assert.ok(r.navigations.includes('/docente'));
    assert.equal(r.navigations.filter(h => h === '/docente').length, 1, 'una sola navegación al portal');
  });
});

test('doble clic: un solo POST y el botón queda deshabilitado con «Registrando…»', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => { await gate; return OK_ACCEPTANCE(c); },
  }, async r => {
    await check(r.renderer);
    const form = r.renderer.root.findByType('form');
    await act(async () => {
      void form.props.onSubmit({ preventDefault() {} });
      void form.props.onSubmit({ preventDefault() {} });
    });
    assert.equal(r.requests.length, 1);
    assert.equal(text(submitButton(r.renderer)), 'Registrando…');
    assert.equal(submitButton(r.renderer).props.disabled, true);
    release();
    await tick(r);
    assert.equal(r.requests.length, 1);
  });
});

test('error de red o 5xx: mensaje propio con «Reintentar» que vuelve a enviar', async () => {
  let calls = 0;
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => {
      if (c.method === 'get') throw httpError(c, 503, {}); // rehidratación: falla y conserva lo guardado
      calls += 1;
      if (calls === 1) throw httpError(c, 503, { message: 'detalle interno' });
      return OK_ACCEPTANCE(c);
    },
  }, async r => {
    await check(r.renderer);
    await submit(r.renderer);
    const alert = alerts(r.renderer)[0];
    assert.match(text(alert), /El servicio no está disponible/);
    assert.doesNotMatch(text(alert), /detalle interno/);
    assert.equal(r.navigations.includes('/docente'), false);
    await act(async () => { buttonLabeled(r.renderer, 'Reintentar')!.props.onClick(); });
    await tick(r);
    assert.equal(r.requests.length, 2);
    assert.ok(r.navigations.includes('/docente'));
  });
});

test('409 de versión: mensaje de actualización, sin «Reintentar» y sin poder volver a enviar', async () => {
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => { throw httpError(c, 409, { error: 'Conflict', message: 'texto del servidor', code: 'USAGE_POLICY_VERSION_MISMATCH' }); },
  }, async r => {
    await check(r.renderer);
    await submit(r.renderer);
    assert.equal(text(alerts(r.renderer)[0]), 'La política se actualizó. Vuelve a iniciar sesión para revisar la versión vigente.');
    assert.equal(buttonLabeled(r.renderer, 'Reintentar'), undefined);
    assert.equal(submitButton(r.renderer).props.disabled, true);
    assert.ok(buttonLabeled(r.renderer, 'Cerrar sesión'));
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY) !== null, true, 'el pendiente se conserva');
    assert.equal(r.navigations.includes('/docente'), false);
  });
});

test('403 sin code: mensaje de cuenta y «Cerrar sesión»', async () => {
  await withAuth({
    stored: { token: jwt('DIRECTIVO'), role: 'DIRECTIVO' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => { throw httpError(c, 403, { error: 'Forbidden', message: 'texto del servidor' }); },
  }, async r => {
    await check(r.renderer);
    await submit(r.renderer);
    assert.equal(text(alerts(r.renderer)[0]), 'Tu cuenta no puede aceptar la política. Comunícate con la Dirección.');
    assert.equal(buttonLabeled(r.renderer, 'Reintentar'), undefined);
    assert.ok(buttonLabeled(r.renderer, 'Cerrar sesión'));
  });
});

test('versión sin texto en el catálogo: error bloqueante con solo «Cerrar sesión» y sin POST', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v9'), pathname: USAGE_POLICY_ROUTE, page: policyPage() }, async r => {
    assert.equal(alerts(r.renderer).length, 1);
    assert.match(text(alerts(r.renderer)[0]), /No se pudo mostrar la política de uso vigente/);
    assert.deepEqual(buttons(r.renderer).map(b => text(b)), ['Cerrar sesión']);
    assert.equal(r.renderer.root.findAllByType('form').length, 0);
    assert.equal(r.renderer.root.findAllByType('input').length, 0);
    assert.equal(r.requests.length, 0);
  });
});

test('el catálogo de producción sin entrada para la versión también bloquea sin POST', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v99'), pathname: USAGE_POLICY_ROUTE, page: <AceptacionPolitica /> }, async r => {
    assert.deepEqual(buttons(r.renderer).map(b => text(b)), ['Cerrar sesión']);
    assert.equal(r.requests.length, 0);
  });
});

test('sin pendiente la pantalla redirige al portal del rol', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: USAGE_POLICY_ROUTE, page: policyPage() }, async r => {
    assert.deepEqual(r.navigations, ['/docente']);
  });
});

// ── Escudo ───────────────────────────────────────────────────────────────

for (const [role, path] of [['DOCENTE', '/docente'], ['ADMINISTRADOR', '/administrador/alumnos'], ['DIRECTIVO', '/administrador']] as const) {
  test(`con pendiente, ${role} en ${path} no ve el portal y va a /politica-de-uso (recarga incluida)`, async () => {
    // La recarga se simula montando con el pendiente ya guardado en localStorage.
    portalRenders.length = 0;
    await withAuth({
      stored: { token: jwt(role), role }, extraStorage: pending(), pathname: path,
      page: gated(<AuthGuard allowedRoles={[role]}><CountingPortal /></AuthGuard>),
    }, async r => {
      assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
      assert.equal(portalRenders.length, 0, 'el portal no se renderizó ni un instante');
      assert.ok(r.navigations.length > 0);
      assert.ok(r.navigations.every(h => h === USAGE_POLICY_ROUTE), r.navigations.join(','));
      assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
      assert.equal(r.requests.length, 0);
    });
  });
}

test('el escudo bloquea también rutas sin AuthGuard y GuestGuard envía al personal pendiente a la política', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/', page: gated(<Portal />) }, async r => {
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    assert.deepEqual(r.navigations, [USAGE_POLICY_ROUTE]);
  });
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/login/security/administrador', page: <GuestGuard><p>formulario</p></GuestGuard> }, async r => {
    assert.ok(r.navigations.length > 0);
    assert.ok(r.navigations.every(h => h === USAGE_POLICY_ROUTE));
  });
});

test('un pendiente de otro sub se ignora, no bloquea y no sobrevive al login sin política', async () => {
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v-test', 'otra.persona@coraula.local'), pathname: '/docente',
    page: gated(<AuthGuard allowedRoles={['DOCENTE']}><Portal /></AuthGuard>),
  }, async r => {
    assert.ok(shown(r.renderer, 'contenido-del-portal'));
    assert.deepEqual(r.navigations, []);
    assert.equal(r.session().usagePolicyPending, null);
    await act(async () => { r.session().login(jwt('DOCENTE'), 'DOCENTE', false); });
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
  });
});

test('un JSON manipulado en el pendiente se ignora', async () => {
  for (const raw of ['no es json', '{"sub":1,"version":"v1"}', 'null', `{"sub":"${SUB}"}`]) {
    await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: { [USAGE_POLICY_STORAGE_KEY]: raw }, pathname: '/docente' }, async r => {
      assert.equal(r.session().usagePolicyPending, null, raw);
    });
  }
});

test('apoderado y alumno nunca ven la política, ni siquiera con un pendiente forjado', async () => {
  for (const [role, path] of [['APODERADO', '/padre'], ['ESTUDIANTE', '/alumno']] as const) {
    await withAuth({
      stored: { token: jwt(role), role }, extraStorage: pending(), pathname: path,
      page: gated(<AuthGuard allowedRoles={[role]}><Portal /></AuthGuard>),
    }, async r => {
      assert.ok(shown(r.renderer, 'contenido-del-portal'));
      assert.deepEqual(r.navigations, []);
      assert.equal(r.session().usagePolicyPending, null);
      await act(async () => { r.session().login(jwt(role), role, false, { required: true, version: 'v1' }); });
      assert.equal(r.session().usagePolicyPending, null);
      assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    });
  }
});

test('login con la política requerida la guarda con el sub; sin requerirla la borra', async () => {
  await withAuth({ pathname: '/login/security/administrador' }, async r => {
    await act(async () => { r.session().login(jwt('DOCENTE'), 'DOCENTE', false, { required: true, version: 'v1' }); });
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v1' });
    assert.deepEqual(JSON.parse(r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!), { subHash: sha256Hex(SUB), version: 'v1' });
    await act(async () => { r.session().login(jwt('DOCENTE'), 'DOCENTE', false, { required: false, version: 'v1' }); });
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
  });
});

test('logout, invalidación de sesión y completeUsagePolicy borran la clave', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/docente' }, async r => {
    assert.ok(r.storage.getItem(USAGE_POLICY_STORAGE_KEY));
    await act(async () => { r.session().logout(); });
    await tick(r);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().usagePolicyPending, null);
  });
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/docente' }, async r => {
    await act(async () => { window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { code: 'SESSION_REVOKED' } })); });
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().usagePolicyPending, null);
  });
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/docente' }, async r => {
    await act(async () => { r.session().completeUsagePolicy?.(); });
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().usagePolicyPending, null);
  });
});

test('el evento storage con la clave del pendiente sincroniza las demás pestañas', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: '/docente' }, async r => {
    assert.ok(r.session().usagePolicyPending);
    r.storage.removeItem(USAGE_POLICY_STORAGE_KEY);
    await act(async () => { window.dispatchEvent(Object.assign(new Event('storage'), { key: USAGE_POLICY_STORAGE_KEY })); });
    assert.equal(r.session().usagePolicyPending, null);
  });
});

// ── Orden: contraseña → política → portal ────────────────────────────────

test('con contraseña y política pendientes: /cambiar-contrasena, luego /politica-de-uso, y el cambio no borra el pendiente', async () => {
  const newToken = jwt('DOCENTE', { passwordChangeRequired: false });
  await withAuth({
    stored: { token: jwt('DOCENTE', { passwordChangeRequired: true }), role: 'DOCENTE' }, extraStorage: pending('v1'), pathname: '/docente',
    page: gated(<AuthGuard allowedRoles={['DOCENTE']}><Portal /></AuthGuard>),
    // La respuesta del cambio de contraseña trae la política en false y sin versión: no debe pisar el pendiente.
    adapter: async c => okResponse(c, { token: newToken, tokenType: 'Bearer', role: 'DOCENTE', passwordChangeRequired: false, usagePolicyAcceptanceRequired: false, usagePolicyVersion: null }),
  }, async r => {
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    assert.ok(r.navigations.length > 0);
    assert.ok(r.navigations.every(h => h === '/cambiar-contrasena'), r.navigations.join(','));
    assert.equal(r.session().passwordChangeRequired, true);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v1' });
  });
  await withAuth({
    stored: { token: jwt('DOCENTE', { passwordChangeRequired: true }), role: 'DOCENTE' }, extraStorage: pending('v1'), pathname: '/cambiar-contrasena',
    page: gated(<CambioContrasena />),
    adapter: async c => okResponse(c, { token: newToken, tokenType: 'Bearer', role: 'DOCENTE', passwordChangeRequired: false, usagePolicyAcceptanceRequired: false, usagePolicyVersion: null }),
  }, async r => {
    await act(async () => {
      r.renderer.root.findByProps({ id: 'current-password' }).props.onChange({ target: { value: 'synthetic-current-password' } });
      r.renderer.root.findByProps({ id: 'new-password' }).props.onChange({ target: { value: 'synthetic-new-password-2026' } });
      r.renderer.root.findByProps({ id: 'confirm-password' }).props.onChange({ target: { value: 'synthetic-new-password-2026' } });
    });
    await act(async () => { await r.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
    await tick(r);
    assert.equal(r.session().passwordChangeRequired, false);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v1' });
    assert.deepEqual(JSON.parse(r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!), { subHash: sha256Hex(SUB), version: 'v1' });
    assert.equal(r.navigations.at(-1), USAGE_POLICY_ROUTE);
    assert.equal(r.navigations.includes('/docente'), false);
  });
});

// ── SECURITY: hash del sub, sub ausente y carrera con el cierre de sesión ──

test('sha256Hex coincide con los vectores conocidos', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex('a'.repeat(1000)), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  // Referencia independiente (node:crypto) con caracteres no ASCII: tildes, eñe y un correo con tilde.
  for (const text of ['política ñ', 'josé.peña@coraula.local', 'ß€😀']) {
    assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'), text);
  }
  assert.equal(sha256Hex('política ñ'), createHash('sha256').update('política ñ', 'utf8').digest('hex'));
});

test('el pendiente persistido no contiene el correo en claro', async () => {
  await withAuth({ pathname: '/login/security/administrador' }, async r => {
    await act(async () => { r.session().login(jwt('DOCENTE'), 'DOCENTE', false, { required: true, version: 'v1' }); });
    const raw = r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!;
    assert.equal(raw.includes(SUB), false);
    assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['subHash', 'version']);
  });
});

test('un pendiente con el sub en claro (formato anterior) se ignora', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: { [USAGE_POLICY_STORAGE_KEY]: JSON.stringify({ sub: SUB, version: 'v1' }) }, pathname: '/docente' }, async r => {
    assert.equal(r.session().usagePolicyPending, null);
  });
});

test('login con política pendiente y JWT sin sub falla cerrado: sesión invalidada y sin pendiente', async () => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const sinSub = `${encode({ alg: 'HS256' })}.${encode({ role: 'DOCENTE', exp: Math.floor(Date.now() / 1000) + 3600 })}.firma`;
  await withAuth({ pathname: '/login/security/administrador' }, async r => {
    await act(async () => { r.session().login(sinSub, 'DOCENTE', false, { required: true, version: 'v1' }); });
    assert.equal(r.session().status, 'unauthenticated');
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem('token'), null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
  });
});

test('«Cerrar sesión» se deshabilita mientras se envía', async () => {
  let release: () => void = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => { await hold; return OK_ACCEPTANCE(c); },
  }, async r => {
    await check(r.renderer);
    await act(async () => { void r.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
    assert.equal(buttonLabeled(r.renderer, 'Cerrar sesión')!.props.disabled, true);
    release();
    await tick(r);
  });
});

test('carrera: logout con el POST en vuelo y luego el 200 no navega al portal ni completa la política', async () => {
  let release: () => void = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => {
      if (c.url === '/v1/auth/logout') return okResponse(c, null, 204);
      await hold;
      return OK_ACCEPTANCE(c);
    },
  }, async r => {
    await check(r.renderer);
    await act(async () => { void r.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
    await act(async () => { r.session().logout(); });
    assert.equal(r.session().status, 'unauthenticated');
    release();
    await tick(r);
    assert.equal(r.navigations.includes('/docente'), false, 'no hay router.replace al portal');
    assert.equal(r.session().status, 'unauthenticated');
    assert.equal(r.storage.getItem('token'), null);
  });
});

test('la pantalla envuelve su contenido en un único landmark main', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage() }, async r => {
    assert.equal(r.renderer.root.findAll(n => n.type === 'main').length, 1);
    assert.equal(r.renderer.root.findByType('main').findByType('h1').children.join(''), 'Política de uso');
  });
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v9'), pathname: USAGE_POLICY_ROUTE, page: policyPage() }, async r => {
    assert.equal(r.renderer.root.findAll(n => n.type === 'main').length, 1);
  });
});

test('multi-pestaña: si el token cambia durante el POST, no se completa ni se navega y se conserva el pendiente nuevo', async () => {
  let release: () => void = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  await withAuth({
    stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(),
    adapter: async c => { await hold; return OK_ACCEPTANCE(c); },
  }, async r => {
    await check(r.renderer);
    await act(async () => { void r.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
    const newToken = jwt('DOCENTE', { salt: 'otra-pestana' });
    await act(async () => { r.session().login(newToken, 'DOCENTE', false, { required: true, version: 'v-test' }); });
    release();
    await tick(r);
    assert.equal(r.navigations.includes('/docente'), false, 'no navega al portal');
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.deepEqual(JSON.parse(r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!), { subHash: sha256Hex(SUB), version: 'v-test' });
    assert.equal(r.storage.getItem('token'), newToken);
    assert.equal(r.session().status, 'authenticated');
  });
});

// ── FRONT #224: el servidor exige la aceptación (BACK #203) y GET /v1/me/usage-policy rehidrata el estado ──

interface PolicyServer {
  status: unknown;
  /** Estado HTTP con el que falla el GET, 'network' para un fallo sin respuesta, o null si responde. */
  failure: number | 'network' | null;
  /** Mientras exista, el GET espera a que se resuelva. */
  hold: Promise<void> | null;
}
const STATUS_PENDING = { currentVersion: 'v-test', accepted: false, acceptedAt: null };
const STATUS_ACCEPTED = { currentVersion: 'v-test', accepted: true, acceptedAt: '2026-12-08T15:00:00Z' };
const policyServer = (status: unknown = STATUS_ACCEPTED): PolicyServer => ({ status, failure: null, hold: null });
const PROTECTED_URL = '/v1/teacher/courses';

/** Backend simulado: GET de estado configurable, logout 204 y una ruta protegida que responde el 403 de la política. */
const serverAdapter = (server: PolicyServer) => async (config: Parameters<typeof okResponse>[0]) => {
  if (config.url === USAGE_POLICY_STATUS_PATH) {
    if (server.hold) await server.hold;
    if (server.failure === 'network') throw new Error('sin conexión');
    if (typeof server.failure === 'number') throw httpError(config, server.failure, { error: 'x', message: 'detalle interno' });
    return okResponse(config, server.status);
  }
  if (config.url === PROTECTED_URL) throw httpError(config, 403, { error: 'Forbidden', message: 'texto del servidor', code: 'USAGE_POLICY_ACCEPTANCE_REQUIRED' });
  return okResponse(config, null, 204);
};
const call403 = (url = PROTECTED_URL) => act(async () => { await httpClient.get(url).catch(() => undefined); });
const holdUntil = () => { let release: () => void = () => {}; const hold = new Promise<void>(resolve => { release = resolve; }); return { hold, release }; };
const docentePortal = gated(<AuthGuard allowedRoles={['DOCENTE']}><Portal /></AuthGuard>);

test('httpClient: 403 con USAGE_POLICY_ACCEPTANCE_REQUIRED despacha el evento sin el message; sin código, otro código o PASSWORD_CHANGE_REQUIRED no lo despachan', async () => {
  let reply: { code?: string } = {};
  const token = jwt('DOCENTE');
  await withAuth({ stored: { token, role: 'DOCENTE' }, adapter: async c => { if (c.url !== '/v1/x') return okResponse(c, STATUS_ACCEPTED); throw httpError(c, 403, { error: 'Forbidden', message: 'secreto', ...reply }); } }, async () => {
    const events: Event[] = [];
    const listener = (event: Event) => { events.push(event); };
    window.addEventListener(USAGE_POLICY_REQUIRED_EVENT, listener);
    try {
      reply = { code: 'USAGE_POLICY_ACCEPTANCE_REQUIRED' };
      await httpClient.get('/v1/x').catch(() => undefined);
      assert.equal(events.length, 1);
      // SECURITY: el detalle lleva solo la huella del token, nunca el token ni el message.
      assert.deepEqual((events[0] as CustomEvent).detail, { tokenHash: sha256Hex(token) });
      assert.doesNotMatch(JSON.stringify((events[0] as CustomEvent).detail), /secreto/);
      for (const other of [{}, { code: 'OTRO' }, { code: 'PASSWORD_CHANGE_REQUIRED' }]) {
        reply = other;
        await httpClient.get('/v1/x').catch(() => undefined);
      }
      assert.equal(events.length, 1);
    } finally {
      window.removeEventListener(USAGE_POLICY_REQUIRED_EVENT, listener);
    }
  });
});

test('usagePolicyService.getStatus: GET a la ruta del estado y validación estricta del cuerpo', async () => {
  assert.equal(USAGE_POLICY_STATUS_PATH, '/v1/me/usage-policy');
  const server = policyServer(STATUS_PENDING);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, adapter: serverAdapter(server) }, async r => {
    const before = r.policyRequests.length;
    assert.deepEqual(await usagePolicyService.getStatus(), STATUS_PENDING);
    assert.deepEqual(await usagePolicyService.getStatus({ signal: new AbortController().signal }), STATUS_PENDING);
    assert.deepEqual(r.policyRequests.slice(before).map(q => [q.method, q.url]), [['GET', '/v1/me/usage-policy'], ['GET', '/v1/me/usage-policy']]);
    server.status = STATUS_ACCEPTED;
    assert.equal((await usagePolicyService.getStatus()).acceptedAt, '2026-12-08T15:00:00Z');
    for (const invalid of [null, 'texto', {}, { currentVersion: '', accepted: false, acceptedAt: null }, { currentVersion: 'x'.repeat(65), accepted: false, acceptedAt: null },
      { currentVersion: 1, accepted: false, acceptedAt: null }, { currentVersion: 'v1', accepted: 'no', acceptedAt: null }, { currentVersion: 'v1', accepted: true, acceptedAt: 5 },
      { currentVersion: 'v1', accepted: true }]) {
      server.status = invalid;
      await assert.rejects(usagePolicyService.getStatus(), /Respuesta inválida/, JSON.stringify(invalid));
    }
  });
});

test('rehidratación: accepted=false sin pendiente guardado deja el pendiente con la versión vigente, lo persiste y redirige', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(policyServer(STATUS_PENDING)) }, async r => {
    assert.equal(r.policyRequests.length, 1);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.deepEqual(JSON.parse(r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!), { subHash: sha256Hex(SUB), version: 'v-test' });
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    assert.ok(r.navigations.length > 0 && r.navigations.every(h => h === USAGE_POLICY_ROUTE), r.navigations.join(','));
    assert.equal(r.session().usagePolicyChecking, false);
  });
});

test('rehidratación: accepted=true con pendiente guardado lo limpia (memoria y almacenamiento) y deja ver el portal', async () => {
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v-test'), pathname: '/docente', page: docentePortal, adapter: serverAdapter(policyServer(STATUS_ACCEPTED)) }, async r => {
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.ok(shown(r.renderer, 'contenido-del-portal'));
  });
});

test('rehidratación: red, 500, 503, 403 sin código y cuerpo inválido conservan lo guardado (con o sin pendiente)', async () => {
  for (const failure of ['network', 500, 503, 403] as const) {
    const server = policyServer(); server.failure = failure;
    await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v-test'), pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
      assert.equal(r.policyRequests.length, 1, String(failure));
      assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' }, String(failure));
      assert.deepEqual(JSON.parse(r.storage.getItem(USAGE_POLICY_STORAGE_KEY)!), { subHash: sha256Hex(SUB), version: 'v-test' });
      assert.equal(r.session().usagePolicyChecking, false);
    });
    await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
      assert.equal(r.session().usagePolicyPending, null, `${failure} sin guardado`);
      assert.ok(shown(r.renderer, 'contenido-del-portal'), `${failure}: usa el respaldo y deja pasar`);
    });
  }
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v-test'), pathname: '/docente', adapter: serverAdapter(policyServer({ currentVersion: 5, accepted: 'sí' })) }, async r => {
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.ok(r.storage.getItem(USAGE_POLICY_STORAGE_KEY));
  });
});

test('rehidratación: apoderado y alumno no consultan el estado', async () => {
  for (const [role, path] of [['APODERADO', '/padre'], ['ESTUDIANTE', '/alumno']] as const) {
    await withAuth({ stored: { token: jwt(role), role }, pathname: path, adapter: serverAdapter(policyServer(STATUS_PENDING)) }, async r => {
      assert.equal(r.policyRequests.length, 0, role);
      assert.equal(r.session().usagePolicyPending, null);
      assert.equal(r.session().usagePolicyChecking, false);
    });
  }
});

test('rehidratación: con la contraseña pendiente no hay GET; con el token nuevo del cambio sí', async () => {
  await withAuth({
    stored: { token: jwt('DOCENTE', { passwordChangeRequired: true }), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(policyServer(STATUS_PENDING)),
  }, async r => {
    assert.equal(r.policyRequests.length, 0);
    assert.equal(r.session().usagePolicyChecking, false);
    await act(async () => { r.session().login(jwt('DOCENTE', { passwordChangeRequired: false, salt: 'nuevo' }), 'DOCENTE', false); });
    await tick(r);
    assert.equal(r.policyRequests.length, 1);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
  });
});

test('el login con el estado de la política conocido no consulta el GET', async () => {
  await withAuth({ pathname: '/login/security/administrador', adapter: serverAdapter(policyServer(STATUS_PENDING)) }, async r => {
    await act(async () => { r.session().login(jwt('DOCENTE'), 'DOCENTE', false, { required: false, version: 'v1' }); });
    await tick(r);
    assert.equal(r.policyRequests.length, 0);
    assert.equal(r.session().usagePolicyChecking, false);
  });
});

test('evento: el 403 del servidor deja al personal pendiente, consulta la versión vigente y lo redirige a /politica-de-uso', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
    assert.ok(shown(r.renderer, 'contenido-del-portal'));
    assert.deepEqual(r.navigations, []);
    server.status = STATUS_PENDING;
    await call403();
    await tick(r);
    assert.equal(r.policyRequests.length, 2);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY) !== null, true);
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    assert.ok(r.navigations.length > 0 && r.navigations.every(h => h === USAGE_POLICY_ROUTE), r.navigations.join(','));
  });
});

test('evento: apoderado y alumno lo ignoran', async () => {
  for (const [role, path] of [['APODERADO', '/padre'], ['ESTUDIANTE', '/alumno']] as const) {
    await withAuth({ stored: { token: jwt(role), role }, pathname: path, adapter: serverAdapter(policyServer(STATUS_PENDING)) }, async r => {
      await call403();
      await tick(r);
      assert.equal(r.policyRequests.length, 0, role);
      assert.equal(r.session().usagePolicyPending, null);
      assert.deepEqual(r.navigations, []);
    });
  }
});

test('evento: se ignora con un cierre de sesión voluntario en curso', async () => {
  const { hold, release } = holdUntil();
  const logoutToken = jwt('DOCENTE');
  await withAuth({
    stored: { token: logoutToken, role: 'DOCENTE' }, pathname: '/docente',
    adapter: async c => { if (c.url === '/v1/auth/logout') { await hold; return okResponse(c, null, 204); } return serverAdapter(policyServer(STATUS_ACCEPTED))(c); },
  }, async r => {
    const before = r.policyRequests.length;
    await act(async () => { r.session().logout(); });
    await act(async () => { window.dispatchEvent(new CustomEvent(USAGE_POLICY_REQUIRED_EVENT, { detail: { tokenHash: sha256Hex(logoutToken) } })); });
    assert.equal(r.policyRequests.length, before);
    assert.equal(r.session().usagePolicyPending, null);
    release();
    await tick(r);
  });
});

test('evento: estando en /politica-de-uso no hay otra redirección', async () => {
  const server = policyServer(STATUS_PENDING);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending(), pathname: USAGE_POLICY_ROUTE, page: policyPage(), adapter: serverAdapter(server) }, async r => {
    await call403();
    await tick(r);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.deepEqual(r.navigations, []);
    assert.ok(shown(r.renderer, 'Documento de prueba'));
  });
});

test('evento: con la contraseña pendiente gana /cambiar-contrasena y no se consulta la política', async () => {
  await withAuth({
    stored: { token: jwt('DOCENTE', { passwordChangeRequired: true }), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(policyServer(STATUS_PENDING)),
  }, async r => {
    await call403();
    await tick(r);
    assert.equal(r.policyRequests.length, 0);
    assert.ok(r.navigations.length > 0 && r.navigations.every(h => h === '/cambiar-contrasena'), r.navigations.join(','));
  });
});

test('evento: tres 403 simultáneos producen un solo GET', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
    const before = r.policyRequests.length;
    const { hold, release } = holdUntil();
    server.hold = hold; server.status = STATUS_PENDING;
    await act(async () => { await Promise.all([1, 2, 3].map(() => httpClient.get(PROTECTED_URL).catch(() => undefined))); });
    assert.equal(r.policyRequests.length - before, 1);
    release();
    await tick(r);
    assert.equal(r.policyRequests.length - before, 1);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
  });
});

test('carrera: logout con el GET en vuelo descarta la respuesta tardía', async () => {
  const server = policyServer(STATUS_PENDING);
  const { hold, release } = holdUntil();
  server.hold = hold;
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', adapter: serverAdapter(server) }, async r => {
    assert.equal(r.policyRequests.length, 1);
    await act(async () => { r.session().logout(); });
    release();
    await tick(r);
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().status, 'unauthenticated');
  });
});

test('carrera: si otra pestaña cambia el token con el GET en vuelo, la respuesta vieja se descarta', async () => {
  const server = policyServer(STATUS_PENDING);
  const { hold, release } = holdUntil();
  server.hold = hold;
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', adapter: serverAdapter(server) }, async r => {
    const newToken = jwt('DOCENTE', { salt: 'otra-pestana' });
    await act(async () => { r.session().login(newToken, 'DOCENTE', false, { required: false, version: 'v-test' }); });
    release();
    await tick(r);
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.storage.getItem('token'), newToken);
  });
  // Mismo caso sin pasar por login(): el token del almacenamiento cambia por debajo.
  const second = policyServer(STATUS_PENDING);
  const gate = holdUntil();
  second.hold = gate.hold;
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', adapter: serverAdapter(second) }, async r => {
    r.storage.setItem('token', jwt('DOCENTE', { salt: 'distinto' }));
    gate.release();
    await tick(r);
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
  });
});

test('D1: el personal sin pendiente guardado ve el cargador hasta la primera respuesta del GET', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  const { hold, release } = holdUntil();
  server.hold = hold;
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: <CountingGate />, adapter: serverAdapter(server) }, async r => {
    assert.equal(r.session().usagePolicyChecking, true);
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    assert.equal(portalRenders.length, 0, 'el portal no se montó ni un instante');
    release();
    await tick(r);
    assert.equal(r.session().usagePolicyChecking, false);
    assert.ok(shown(r.renderer, 'contenido-del-portal'));
  });
});
function CountingGate() { return gated(<AuthGuard allowedRoles={['DOCENTE']}><CountingPortal /></AuthGuard>); }

test('D1: si el GET no responde, a los API_TIMEOUT se usa el respaldo del almacenamiento', async () => {
  portalRenders.length = 0;
  const server = policyServer(STATUS_ACCEPTED);
  server.hold = new Promise<void>(() => {}); // nunca responde
  mock.timers.enable({ apis: ['setTimeout'] });
  const pump = setInterval(() => mock.timers.tick(50), 1);
  try {
    await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: <CountingGate />, adapter: serverAdapter(server) }, async r => {
      assert.equal(r.session().usagePolicyChecking, true);
      await act(async () => { mock.timers.tick(API_TIMEOUT); });
      await tick(r);
      assert.equal(r.session().usagePolicyChecking, false, `el tope de ${API_TIMEOUT} ms libera la espera`);
      assert.ok(shown(r.renderer, 'contenido-del-portal'));
    });
  } finally {
    clearInterval(pump);
    mock.timers.reset();
  }
});

test('D2: con el pendiente sin versión la pantalla ofrece «Reintentar», que vuelve a consultar el GET', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: USAGE_POLICY_ROUTE, page: policyPage(), adapter: serverAdapter(server) }, async r => {
    server.failure = 503;
    await call403();
    await tick(r);
    assert.deepEqual(r.session().usagePolicyPending, { version: '' });
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null, 'una versión vacía no se persiste');
    assert.match(text(alerts(r.renderer)[0]), /No se pudo consultar la política de uso vigente/);
    assert.equal(shown(r.renderer, 'No se pudo mostrar la política de uso vigente'), false, 'no es el error bloqueante de versión sin texto');
    assert.equal(r.renderer.root.findAllByType('form').length, 0);
    const before = r.policyRequests.length;
    server.failure = null; server.status = STATUS_PENDING;
    await act(async () => { buttonLabeled(r.renderer, 'Reintentar')!.props.onClick(); });
    await tick(r);
    assert.equal(r.policyRequests.length - before, 1);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
    assert.equal(r.renderer.root.findAllByType('form').length, 1);
    assert.ok(shown(r.renderer, 'Documento de prueba'));
  });
});

// ── FRONT #224: correcciones de revisión y seguridad ─────────────────────

/** JWT del personal sin `sub`. */
function jwtWithoutSub(role: BackendRole): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ role, exp: Math.floor(Date.now() / 1000) + 3600 })}.firma`;
}

test('JWT del personal sin sub: no hay GET y el cargador se libera con el respaldo (sin quedar en blanco)', async () => {
  const server = policyServer(STATUS_PENDING);
  await withAuth({ stored: { token: jwtWithoutSub('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
    await tick(r);
    assert.equal(r.policyRequests.length, 0);
    assert.equal(r.session().status, 'authenticated');
    assert.equal(r.session().usagePolicyChecking, false);
    assert.ok(shown(r.renderer, 'contenido-del-portal'));
  });
});

test('R6: con el 403 y el GET en vuelo la pantalla muestra el cargador, no el aviso; el aviso aparece solo tras el fallo', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: USAGE_POLICY_ROUTE, extraStorage: {}, page: policyPage(), adapter: serverAdapter(server) }, async r => {
    // Sin pendiente la pantalla redirige al portal; se parte de una sesión con la política ya aceptada y se fuerza el 403.
    const { hold, release } = holdUntil();
    server.hold = hold; server.failure = 503;
    await call403();
    assert.deepEqual(r.session().usagePolicyPending, { version: '' });
    assert.equal(r.session().usagePolicyFetching, true);
    assert.equal(alerts(r.renderer).length, 0, 'sin aviso mientras la consulta sigue en vuelo');
    assert.equal(buttonLabeled(r.renderer, 'Reintentar'), undefined);
    release();
    await tick(r);
    assert.equal(r.session().usagePolicyFetching, false);
    assert.match(text(alerts(r.renderer)[0]), /No se pudo consultar la política de uso vigente/);
    assert.ok(buttonLabeled(r.renderer, 'Reintentar'));
  });
});

test('«Reintentar» se deshabilita con «Consultando…» y aria-busy mientras la consulta está en vuelo', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: USAGE_POLICY_ROUTE, page: policyPage(), adapter: serverAdapter(server) }, async r => {
    server.failure = 503;
    await call403();
    await tick(r);
    const button = buttonLabeled(r.renderer, 'Reintentar')!;
    assert.equal(button.props.disabled, false);
    const { hold, release } = holdUntil();
    server.hold = hold;
    await act(async () => { button.props.onClick(); });
    const busy = buttonLabeled(r.renderer, 'Consultando…')!;
    assert.ok(busy);
    assert.equal(busy.props.disabled, true);
    assert.equal(busy.props['aria-busy'], true);
    server.failure = null; server.status = STATUS_PENDING;
    release();
    await tick(r);
    assert.equal(buttonLabeled(r.renderer, 'Consultando…'), undefined);
    assert.deepEqual(r.session().usagePolicyPending, { version: 'v-test' });
  });
});

test('M1: el pendiente sin versión sobrevive a validateSession y al evento storage mientras el token no cambie', async () => {
  const server = policyServer(STATUS_ACCEPTED);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
    server.failure = 503;
    await call403();
    await tick(r);
    assert.deepEqual(r.session().usagePolicyPending, { version: '' });
    await act(async () => { r.session().validateSession(); });
    assert.deepEqual(r.session().usagePolicyPending, { version: '' });
    await act(async () => { window.dispatchEvent(Object.assign(new Event('storage'), { key: USAGE_POLICY_STORAGE_KEY })); });
    assert.deepEqual(r.session().usagePolicyPending, { version: '' });
    assert.equal(shown(r.renderer, 'contenido-del-portal'), false);
    // Con otro token (otra sesión) el pendiente vacío no se hereda.
    r.storage.setItem('token', jwt('DOCENTE', { salt: 'otra' }));
    await act(async () => { r.session().validateSession(); });
    assert.equal(r.session().usagePolicyPending, null);
  });
});

test('B1: aceptar aborta el GET en vuelo; su accepted=false tardío no reimpone el pendiente', async () => {
  const server = policyServer(STATUS_PENDING);
  const { hold, release } = holdUntil();
  server.hold = hold;
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, extraStorage: pending('v-test'), pathname: '/docente', adapter: serverAdapter(server) }, async r => {
    assert.equal(r.policyRequests.length, 1);
    await act(async () => { r.session().completeUsagePolicy?.(); });
    release();
    await tick(r);
    assert.equal(r.session().usagePolicyPending, null);
    assert.equal(r.storage.getItem(USAGE_POLICY_STORAGE_KEY), null);
    assert.equal(r.session().usagePolicyChecking, false, 'tras aceptar no queda el cargador');
  });
});

test('B2: un 403 tardío de otra cuenta (huella de otro token) se descarta', async () => {
  const server = policyServer(STATUS_PENDING);
  await withAuth({ stored: { token: jwt('DOCENTE'), role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(server) }, async r => {
    const before = r.policyRequests.length;
    server.status = STATUS_PENDING;
    await act(async () => {
      for (const detail of [{ tokenHash: sha256Hex('otro-token') }, {}, null]) window.dispatchEvent(new CustomEvent(USAGE_POLICY_REQUIRED_EVENT, { detail }));
    });
    await tick(r);
    assert.equal(r.policyRequests.length, before);
  });
  // Con la huella del token vigente sí actúa.
  const token = jwt('DOCENTE');
  await withAuth({ stored: { token, role: 'DOCENTE' }, pathname: '/docente', page: docentePortal, adapter: serverAdapter(policyServer(STATUS_ACCEPTED)) }, async r => {
    const before = r.policyRequests.length;
    await act(async () => { window.dispatchEvent(new CustomEvent(USAGE_POLICY_REQUIRED_EVENT, { detail: { tokenHash: sha256Hex(token) } })); });
    await tick(r);
    assert.equal(r.policyRequests.length - before, 1);
  });
});
