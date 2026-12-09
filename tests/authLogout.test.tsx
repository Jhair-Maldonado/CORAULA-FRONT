import test from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react-test-renderer';
import type { InternalAxiosRequestConfig } from 'axios';
import { httpError, jwt, okResponse, withAuth } from './helpers/authHarness';
import { AUTH_NOTICE_KEY } from '../src/utils/authNotice';
import { authService, LOGOUT_TIMEOUT_MS } from '../src/services/authService';
import httpClient from '../src/services/httpClient';
import { createMockAdapter } from '../src/mocks/http/mockAdapter';
import { createMockToken, MOCK_USERS } from '../src/mocks/http/mockAuth';
import type { BackendRole } from '../src/types';

// FRONT #186 (RFC-027): el cierre de sesión revoca el token en el backend antes de borrarlo localmente.

const stored = (role: BackendRole = 'DOCENTE') => ({ token: jwt(role), role });

test('logout limpia token y rol de inmediato y revoca la copia del token con Authorization explícita', async () => {
  const session = stored('DOCENTE');
  await withAuth({ stored: session }, async h => {
    await act(async () => { h.session().logout(); });
    await h.settle();
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].method, 'POST');
    assert.equal(h.requests[0].url, '/v1/auth/logout');
    assert.equal(h.requests[0].authorization, `Bearer ${session.token}`);
    assert.equal(h.requests[0].storedTokenAtRequest, null, 'el storage ya estaba vacío cuando salió la petición');
    assert.equal(h.storage.getItem('token'), null);
    assert.equal(h.storage.getItem('role'), null);
    assert.equal(h.session().status, 'unauthenticated');
    assert.deepEqual(h.replaced, ['/']);
  });
});

test('el storage queda vacío ANTES de que se resuelva la petición de revocación', async () => {
  const session = stored('ESTUDIANTE');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await withAuth({ stored: session, adapter: async config => { await gate; return okResponse(config, null, 204); } }, async h => {
    await act(async () => { h.session().logout(); });
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].authorization, `Bearer ${session.token}`);
    assert.equal(h.storage.getItem('token'), null);
    assert.equal(h.storage.getItem('role'), null);
    assert.equal(h.session().status, 'unauthenticated');
    assert.deepEqual(h.replaced, [], 'aún no navega: espera la respuesta');
    release();
    await h.settle();
    assert.deepEqual(h.replaced, ['/']);
  });
});

test('un 401 SESSION_REVOKED simultáneo al cierre voluntario no provoca una segunda navegación ni aviso', async () => {
  await withAuth({
    stored: stored('DOCENTE'),
    adapter: async config => { await new Promise(resolve => setTimeout(resolve, 10)); return okResponse(config, null, 204); },
  }, async h => {
    await act(async () => { h.session().logout(); });
    h.storage.setItem('role', 'DOCENTE');
    await act(async () => { window.dispatchEvent(new CustomEvent('auth:unauthorized', { detail: { code: 'SESSION_REVOKED' } })); });
    await h.settle();
    assert.deepEqual(h.replaced, ['/']);
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
  });
});

for (const [name, reply] of [
  ['un error de red', (config: InternalAxiosRequestConfig) => Promise.reject(Object.assign(new Error('Network Error'), { config }))],
  ['un 401', (config: InternalAxiosRequestConfig) => Promise.reject(httpError(config, 401, { error: 'Unauthorized', message: 'x' }))],
  ['un 500', (config: InternalAxiosRequestConfig) => Promise.reject(httpError(config, 500, { error: 'Internal Server Error', message: 'x' }))],
] as const) {
  test(`ante ${name} del backend la sesión local se borra igual`, async () => {
    await withAuth({ stored: stored('APODERADO'), adapter: async config => reply(config) }, async h => {
      await act(async () => { h.session().logout(); });
      await h.settle();
      assert.equal(h.requests.length, 1);
      assert.equal(h.storage.getItem('token'), null);
      assert.equal(h.storage.getItem('role'), null);
      assert.deepEqual(h.replaced, ['/']);
    });
  });
}

test('con el token expirado no llama al backend y borra la sesión', async () => {
  await withAuth({ stored: stored('DOCENTE') }, async h => {
    h.storage.setItem('token', jwt('DOCENTE', -60));
    await act(async () => { h.session().logout(); });
    await h.settle();
    assert.deepEqual(h.requests, []);
    assert.equal(h.storage.getItem('token'), null);
    assert.deepEqual(h.replaced, ['/']);
  });
});

test('sin token no llama al backend', async () => {
  await withAuth({}, async h => {
    await act(async () => { h.session().logout(); });
    await h.settle();
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.replaced, ['/']);
  });
});

test('un doble clic produce una sola llamada', async () => {
  await withAuth({
    stored: stored('ESTUDIANTE'),
    adapter: async config => { await new Promise(resolve => setTimeout(resolve, 10)); return okResponse(config, null, 204); },
  }, async h => {
    await act(async () => { const { logout } = h.session(); logout(); logout(); });
    await h.settle();
    assert.equal(h.requests.length, 1);
    assert.deepEqual(h.replaced, ['/']);
  });
});

test('el 401 del propio logout no deja aviso ni dispara la expulsión por sesión revocada', async () => {
  await withAuth({
    stored: stored('DOCENTE'),
    // Solo el logout responde 401; la rehidratación de la política (FRONT #224) falla por red y conserva lo guardado.
    adapter: async config => {
      if (config.url !== '/v1/auth/logout') throw new Error('sin conexión');
      throw httpError(config, 401, { error: 'Unauthorized', message: 'x', code: 'SESSION_REVOKED' });
    },
  }, async h => {
    await act(async () => { h.session().logout(); });
    await h.settle();
    assert.equal(h.sessionStore.getItem(AUTH_NOTICE_KEY), null);
    assert.deepEqual(h.replaced, ['/'], 'solo el destino del cierre voluntario');
  });
});

test('authService.logout con el adaptador real usa fetch con keepalive y la cabecera explícita', async () => {
  const original = httpClient.defaults.adapter;
  httpClient.defaults.adapter = ['xhr', 'http', 'fetch'];
  let seen: InternalAxiosRequestConfig | undefined;
  const id = httpClient.interceptors.request.use(config => { seen = config; throw new Error('stop'); });
  try {
    await assert.rejects(authService.logout('token-ficticio'));
    assert.equal(seen?.adapter, 'fetch');
    assert.deepEqual(seen?.fetchOptions, { keepalive: true });
    assert.equal(seen?.timeout, LOGOUT_TIMEOUT_MS);
    assert.equal(seen?.headers.Authorization, 'Bearer token-ficticio');
  } finally {
    httpClient.interceptors.request.eject(id);
    httpClient.defaults.adapter = original;
  }
});

test('authService.logout usa un timeout corto y el modo MOCK responde 204 a los cinco roles', async () => {
  assert.equal(LOGOUT_TIMEOUT_MS, 5000);
  const adapter = createMockAdapter({ latencyMs: 0 });
  const original = httpClient.defaults.adapter;
  const seen: Array<number | undefined> = [];
  httpClient.defaults.adapter = async config => { seen.push(config.timeout); return adapter(config); };
  const globals = ['window', 'localStorage'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  try {
    for (const [email, role] of Object.entries(MOCK_USERS)) {
      const values = new Map([['token', createMockToken(email, role)]]);
      const storage = { getItem: (k: string) => values.get(k) ?? null } as Storage;
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage, dispatchEvent() { return true; } } });
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
      await authService.logout(createMockToken(email, role));
    }
    assert.deepEqual(seen, Object.keys(MOCK_USERS).map(() => LOGOUT_TIMEOUT_MS));
  } finally {
    httpClient.defaults.adapter = original;
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('el interceptor solo respeta un Authorization explícito en el logout', async () => {
  const stored = jwt('DOCENTE');
  await withAuth({ stored: { token: stored, role: 'DOCENTE' } }, async h => {
    await httpClient.get('/v1/otra-ruta', { headers: { Authorization: 'Bearer token-inyectado' } });
    assert.equal(h.requests.at(-1)?.authorization, `Bearer ${stored}`, 'en otras rutas siempre manda el token del storage');
    await httpClient.post('/v1/auth/logout', undefined, { headers: { Authorization: 'Bearer copia-explicita' } });
    assert.equal(h.requests.at(-1)?.authorization, 'Bearer copia-explicita');
  });
});
