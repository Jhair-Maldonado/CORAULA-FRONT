import React from 'react';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { AuthContext, AuthProvider } from '../../src/contexts/AuthContext';
import httpClient from '../../src/services/httpClient';
import type { BackendRole } from '../../src/types';

// Arnés de las pruebas de sesión (FRONT #186): AuthProvider real, navegador y backend simulados, datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

export type Session = NonNullable<React.ContextType<typeof AuthContext>>;

export function jwt(role: BackendRole, expiresInSeconds = 3600): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'synthetic', role, exp: Math.floor(Date.now() / 1000) + expiresInSeconds })}.test-signature`;
}

export function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown): AxiosError {
  return new AxiosError('Synthetic failure', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

export const okResponse = (config: InternalAxiosRequestConfig, data: unknown = null, status = 200): AxiosResponse =>
  ({ status, data, config, statusText: 'OK', headers: new AxiosHeaders() });

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    get length() { return values.size; }, clear: () => values.clear(), getItem: (k: string) => values.get(k) ?? null,
    key: (i: number) => [...values.keys()][i] ?? null, removeItem: (k: string) => { values.delete(k); }, setItem: (k: string, v: string) => { values.set(k, v); },
  } as Storage;
}

export interface RecordedRequest { method: string; url: string; authorization: string | null; storedTokenAtRequest: string | null }

export interface AuthRun {
  renderer: ReactTestRenderer;
  storage: Storage;
  sessionStore: Storage;
  /** Argumentos de cada `window.location.replace`. */
  replaced: string[];
  navigations: string[];
  /** Peticiones del arnés, sin la consulta de rehidratación de la política (va en `policyRequests`). */
  requests: RecordedRequest[];
  /** GET /v1/me/usage-policy que AuthProvider lanza al rehidratar la política del personal (FRONT #224). */
  policyRequests: RecordedRequest[];
  session: () => Session;
  settle: () => Promise<void>;
}

export interface AuthHarnessOptions {
  /** Sesión previa: token y rol en localStorage. */
  stored?: { token: string; role: BackendRole };
  /** Otras claves de localStorage presentes antes de montar (por ejemplo `usagePolicyPending`). */
  extraStorage?: Record<string, string>;
  pathname?: string;
  page?: React.ReactNode;
  adapter?: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
}

/** Monta AuthProvider con un `window`, storages y adaptador de httpClient simulados. */
export async function withAuth(options: AuthHarnessOptions, run: (run: AuthRun) => Promise<void>): Promise<void> {
  const names = ['window', 'localStorage', 'sessionStorage', 'self'];
  const saved = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const storage = fakeStorage({ ...(options.stored ? { token: options.stored.token, role: options.stored.role } : {}), ...options.extraStorage });
  const sessionStore = fakeStorage();
  const replaced: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: Object.assign(new EventTarget(), { localStorage: storage, sessionStorage: sessionStore, location: { href: 'http://localhost:3000/', replace: (href: string) => { replaced.push(href); }, reload() {} } }),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: sessionStore });
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });

  const navigations: string[] = [];
  const requests: RecordedRequest[] = [];
  const policyRequests: RecordedRequest[] = [];
  const router: AppRouterInstance = {
    back() {}, forward() {}, refresh() {}, prefetch() {}, bfcacheId: 'auth-harness',
    push: href => { navigations.push(href); }, replace: href => { navigations.push(href); },
  };
  const originalAdapter = httpClient.defaults.adapter;
  httpClient.defaults.adapter = async config => {
    const recorded: RecordedRequest = {
      method: String(config.method).toUpperCase(), url: String(config.url),
      authorization: (config.headers?.Authorization as string | undefined) ?? null, storedTokenAtRequest: storage.getItem('token'),
    };
    (recorded.method === 'GET' && recorded.url === '/v1/me/usage-policy' ? policyRequests : requests).push(recorded);
    if (options.adapter) return options.adapter(config);
    return okResponse(config, null, 204);
  };
  const captured: { session?: Session } = {};
  function Observe({ children }: { children: React.ReactNode }) {
    const auth = React.useContext(AuthContext);
    React.useLayoutEffect(() => { captured.session = auth; });
    return <>{children}</>;
  }
  const originalError = console.error;
  console.error = () => {};
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <AppRouterContext.Provider value={router}>
          <PathnameContext.Provider value={options.pathname ?? '/administrador'}>
            <AuthProvider><Observe>{options.page ?? <p>contenido</p>}</Observe></AuthProvider>
          </PathnameContext.Provider>
        </AppRouterContext.Provider>,
      );
    });
    const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); };
    await settle();
    await run({ renderer: renderer!, storage, sessionStore, replaced, navigations, requests, policyRequests, session: () => captured.session!, settle });
  } finally {
    if (renderer) await act(async () => { renderer!.unmount(); });
    console.error = originalError;
    httpClient.defaults.adapter = originalAdapter;
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}
