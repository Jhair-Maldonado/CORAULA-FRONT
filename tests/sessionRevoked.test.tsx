import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance } from 'react-test-renderer';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { httpError, jwt, withAuth } from './helpers/authHarness';
import LoginAdministrador from '../feature/login/admin/loginAdministrador';
import StudentLoginPage from '../src/app/login/page';
import { AuthContext } from '../src/contexts/AuthContext';
import httpClient from '../src/services/httpClient';
import { AUTH_NOTICE_KEY, AUTH_NOTICE_TEXT, consumeAuthNotice, setAuthNotice, type AuthNoticeKind } from '../src/utils/authNotice';
import { loginPathForPathname, loginPathForRole } from '../src/utils/authRoutes';
import type { BackendRole } from '../src/types';

// FRONT #186 (RFC-027): 401 SESSION_REVOKED muestra un aviso según el rol y vuelve al login correcto. Datos ficticios.
const revoked = { error: 'Unauthorized', message: 'texto interno del backend', code: 'SESSION_REVOKED' };
const stored = (role: BackendRole) => ({ token: jwt(role), role });

async function requestWith401() {
  await httpClient.get('/v1/algo').catch(() => undefined);
}

for (const [role, kind, login] of [
  ['ADMINISTRADOR', 'SESSION_REVOKED_STAFF', '/login/security/administrador'],
  ['DIRECTIVO', 'SESSION_REVOKED_STAFF', '/login/security/administrador'],
  ['DOCENTE', 'SESSION_REVOKED_STAFF', '/login/security/administrador'],
  ['APODERADO', 'SESSION_REVOKED', '/login'],
  ['ESTUDIANTE', 'SESSION_REVOKED', '/login'],
] as const) {
  test(`401 SESSION_REVOKED de ${role} deja el aviso ${kind} y redirige a ${login}`, async () => {
    await withAuth({ stored: stored(role), adapter: async config => { throw httpError(config, 401, revoked); } }, async h => {
      await act(async () => { await requestWith401(); });
      assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), kind);
      assert.equal(h.storage.getItem('token'), null);
      assert.equal(h.storage.getItem('role'), null);
      assert.equal(h.session().status, 'unauthenticated');
      assert.deepEqual(h.replaced, [login]);
      assert.deepEqual(h.requests.map(r => r.url), ['/v1/algo'], 'no se llama al logout del backend');
    });
  });
}

test('el mensaje del backend nunca se guarda: solo el tipo de la lista blanca', async () => {
  await withAuth({ stored: stored('DOCENTE'), adapter: async config => { throw httpError(config, 401, revoked); } }, async h => {
    await act(async () => { await requestWith401(); });
    assert.ok(!(h.sessionStore.getItem(AUTH_NOTICE_KEY) ?? '').includes('backend'));
  });
});

test('un 401 sin code cierra la sesión local sin aviso y sin la redirección de revocada', async () => {
  await withAuth({ stored: stored('DOCENTE'), adapter: async config => { throw httpError(config, 401, { error: 'Unauthorized', message: 'x' }); } }, async h => {
    await act(async () => { await requestWith401(); });
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
    assert.equal(h.storage.getItem('token'), null);
    assert.equal(h.session().status, 'unauthenticated');
    assert.deepEqual(h.replaced, []);
  });
});

test('un 503 AUTHENTICATION_UNAVAILABLE no cierra la sesión', async () => {
  const session = stored('DOCENTE');
  await withAuth({ stored: session, adapter: async config => { throw httpError(config, 503, { error: 'Service Unavailable', message: 'x', code: 'AUTHENTICATION_UNAVAILABLE' }); } }, async h => {
    await act(async () => { await requestWith401(); });
    assert.equal(h.storage.getItem('token'), session.token);
    assert.equal(h.session().status, 'authenticated');
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
    assert.deepEqual(h.replaced, []);
  });
});

test('varios 401 SESSION_REVOKED simultáneos producen un solo aviso y una sola redirección', async () => {
  await withAuth({ stored: stored('APODERADO'), adapter: async config => { throw httpError(config, 401, revoked); } }, async h => {
    await act(async () => { await Promise.all([requestWith401(), requestWith401(), requestWith401()]); });
    assert.deepEqual(h.replaced, ['/login']);
    assert.equal(consumeAuthNotice(), 'SESSION_REVOKED');
    assert.equal(consumeAuthNotice(), null);
  });
});

test('los destinos por rol y por ruta salen de authRoutes', () => {
  assert.equal(loginPathForRole('DOCENTE'), '/login/security/administrador');
  assert.equal(loginPathForRole('ESTUDIANTE'), '/login');
  assert.equal(loginPathForRole(null), '/login');
  assert.equal(loginPathForPathname('/docente/notas'), '/login/security/administrador');
  assert.equal(loginPathForPathname('/administrador'), '/login/security/administrador');
  assert.equal(loginPathForPathname('/padre'), '/login');
});

test('authNotice: un solo uso, lista blanca y tolerancia a fallos del almacenamiento', async () => {
  await withAuth({}, async h => {
    setAuthNotice('SESSION_REVOKED');
    assert.equal(consumeAuthNotice(), 'SESSION_REVOKED');
    assert.equal(consumeAuthNotice(), null);
    h.sessionStore.setItem(AUTH_NOTICE_KEY, 'Texto cualquiera del backend');
    assert.equal(consumeAuthNotice(), null);
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
    setAuthNotice('otro' as AuthNoticeKind);
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
    const broken = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); }, removeItem() { throw new Error('bloqueado'); } };
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: broken });
    assert.doesNotThrow(() => setAuthNotice('SESSION_REVOKED'));
    assert.equal(consumeAuthNotice(), null);
  });
});

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');

/** Monta un login con sesión ausente (GuestGuard lo muestra) y devuelve el texto y los role="status". */
async function renderLogin(page: React.ReactElement, strict: boolean) {
  const router: AppRouterInstance = { back() {}, forward() {}, refresh() {}, prefetch() {}, bfcacheId: 'notice', push() {}, replace() {} };
  const auth: NonNullable<React.ContextType<typeof AuthContext>> = {
    token: null, role: null, status: 'unauthenticated', sessionValid: false, passwordChangeRequired: false,
    login() {}, logout() {}, validateSession: () => false, isSessionPhysicallyValid: () => false,
  };
  const tree = (
    <AppRouterContext.Provider value={router}><AuthContext.Provider value={auth}>{page}</AuthContext.Provider></AppRouterContext.Provider>
  );
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  const result = { text: text(renderer.root), statuses: renderer.root.findAll(n => n.props.role === 'status').map(text) };
  await act(async () => { renderer.unmount(); });
  return result;
}

for (const [name, page, kind] of [
  ['institucional', <LoginAdministrador key="a" />, 'SESSION_REVOKED_STAFF'],
  ['de apoderados y alumnos', <StudentLoginPage key="s" />, 'SESSION_REVOKED'],
] as const) {
  for (const strict of [false, true]) {
    test(`el login ${name} muestra el aviso una sola vez${strict ? ' (Strict Mode)' : ''}`, async () => {
      await withAuth({}, async h => {
        setAuthNotice(kind);
        const first = await renderLogin(page, strict);
        assert.ok(first.statuses.includes(AUTH_NOTICE_TEXT[kind]), first.text);
        assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
        const second = await renderLogin(page, strict);
        assert.ok(!second.text.includes(AUTH_NOTICE_TEXT[kind]));
      });
    });
  }
}

test('los textos del aviso son los acordados', () => {
  assert.equal(AUTH_NOTICE_TEXT.SESSION_REVOKED_STAFF, 'Tu sesión se cerró porque iniciaste sesión en otro dispositivo.');
  assert.equal(AUTH_NOTICE_TEXT.SESSION_REVOKED, 'Tu sesión se cerró. Vuelve a iniciar sesión.');
});
