import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { PathParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { AxiosError, type AxiosResponse } from 'axios';
import { AuthContext } from '../../src/contexts/AuthContext';
import httpClient from '../../src/services/httpClient';

// Ayudas de las pruebas de asistencia de cuentas y credenciales (BACK #163): sin red, datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

export type Auth = NonNullable<React.ContextType<typeof AuthContext>>;
export const roles = ['ADMINISTRADOR', 'DIRECTIVO', 'DOCENTE', 'APODERADO', 'ESTUDIANTE'] as const;

export function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

/** Error de axios con el cuerpo `{error, message, code}` del backend; sin `status` simula la falta de respuesta. */
export const httpError = (status?: number, code?: string) => new AxiosError('PRIVATE DETAIL', 'ERR_TEST', undefined, undefined,
  status ? { status, data: { error: 'X', message: 'PRIVATE DETAIL', ...(code ? { code } : {}) } } as AxiosResponse : undefined);

export function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export interface RecordedCall { method?: string; url?: string; data?: string; params?: unknown }

/** Sustituye el adaptador de httpClient: registra las llamadas y responde con `handler`. */
export async function withAdapter(handler: (config: RecordedCall) => { status: number; data?: unknown },
  run: (calls: RecordedCall[]) => Promise<void>) {
  const original = httpClient.defaults.adapter;
  const calls: RecordedCall[] = [];
  httpClient.defaults.adapter = async config => { calls.push(config); return { config, statusText: 'OK', headers: {}, data: undefined, ...handler(config) }; };
  try { await run(calls); } finally { httpClient.defaults.adapter = original; }
}

export interface Harness {
  renderer: ReactTestRenderer;
  text: () => string;
  dialog: () => ReactTestInstance | undefined;
  button: (label: string, root?: ReactTestInstance) => ReactTestInstance | undefined;
  click: (label: string, root?: ReactTestInstance) => Promise<void>;
  change: (label: string, value: string) => Promise<void>;
  submitDialog: () => Promise<void>;
}

/** Monta una vista con sesión y ruta ficticias; deja el DOM mínimo que necesitan los diálogos. */
export async function mount(element: React.ReactElement, role: Auth['role'], run: (h: Harness) => Promise<void>, params: Record<string, string> = { id: '7' }) {
  const globals = ['self', 'document', 'HTMLElement'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const doc = { activeElement: null as unknown, body: { style: { overflow: '' } } };
  class Element { focus() { doc.activeElement = this; } querySelectorAll() { return []; } }
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Element });
  const auth: Auth = { token: 'synthetic', role, status: 'authenticated', sessionValid: true,
    login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => {
      renderer = create(<AuthContext.Provider value={auth}><PathParamsContext.Provider value={params}>{element}</PathParamsContext.Provider></AuthContext.Provider>);
    });
    const dialog = () => renderer.root.findAll(node => node.props.role === 'dialog')[0];
    const button = (label: string, root: ReactTestInstance = renderer.root) => root.findAllByType('button').find(node => text(node) === label);
    await run({
      renderer, text: () => text(renderer.root), dialog, button,
      click: async (label, root) => { const node = button(label, root); assert.ok(node, label); assert.equal(!!node.props.disabled, false, label); await act(async () => { node.props.onClick(); }); },
      change: async (label, value) => { await act(async () => { renderer.root.findByProps({ 'aria-label': label }).props.onChange({ target: { value } }); }); },
      submitDialog: async () => { const form = dialog()?.findByType('form'); assert.ok(form, 'dialog form'); await act(async () => { form.props.onSubmit({ preventDefault() {} }); }); },
    });
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    for (const [name, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
}
