import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, AxiosHeaders, isAxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import VistaChatDocente from '../feature/docente/vistas/chat/vistaChatDocente';
import { ChatPadre } from '../feature/padre/vistas/mensajeria/chatPadre';
import VistaMensajesAlumno from '../feature/alumno/vistas/mensajes/vistaMensajesAlumno';
import { ModalNuevaConversacion } from '../src/components/mensajeria/ModalNuevaConversacion';
import { AuthContext } from '../src/contexts/AuthContext';
import { MessagingClockContext } from '../src/hooks/useSendingHours';
import { useConversations } from '../src/hooks/useConversations';
import { useConversationThread } from '../src/hooks/useConversationThread';
import httpClient from '../src/services/httpClient';
import { createMockAdapter, MOCK_ROUTES } from '../src/mocks/http/mockAdapter';
import { MOCK_BLOCKED_TERM } from '../src/mocks/http/fixtures/messaging';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore, type MockStore } from '../src/mocks/http/fixtures/shared';
import { createMockToken } from '../src/mocks/http/mockAuth';
import { messagingService } from '../src/services/messagingService';
import { cargarMatriz } from './helpers/permisosMatriz';
import type { BackendRole } from '../src/types';

// FRONT #187: mensajería en los portales docente, apoderado y alumno. Datos ficticios; ninguna prueba sale a la red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOW = new Date('2026-11-02T15:00:00Z'); // lunes 2 de noviembre de 2026, 10:00 en Lima
const IN_HOURS = () => new Date('2026-11-02T15:00:00Z');
const AFTER_HOURS = () => new Date('2026-11-02T23:30:00Z'); // 18:30 en Lima
const EMAIL: Record<'DOCENTE' | 'APODERADO' | 'ESTUDIANTE', string> = { DOCENTE: 'docente@demo.local', APODERADO: 'padre@demo.local', ESTUDIANTE: 'alumno@demo.local' };

const text = (node: ReactTestInstance): string => node.children.map(child => (typeof child === 'string' ? child : text(child))).join('');

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown = { error: 'X', message: 'PRIVATE DETAIL' }): AxiosError {
  return new AxiosError('PRIVATE DETAIL', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
}

type Adapter = (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>;

function backend(store: MockStore, role: keyof typeof EMAIL): Adapter {
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = createMockToken(EMAIL[role], role);
  return config => mock({ ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) });
}

const session = (role: BackendRole): NonNullable<React.ContextType<typeof AuthContext>> => ({
  token: 'synthetic', role, status: 'authenticated', sessionValid: true, login() {}, logout() {}, validateSession() {}, isSessionPhysicallyValid: () => true,
});

interface Doc { activeElement: unknown; visibilityState: string; body: { style: { overflow: string } } }

interface View {
  renderer: ReactTestRenderer;
  calls: InternalAxiosRequestConfig[];
  store: MockStore;
  text: () => string;
  settle: () => Promise<void>;
  buttons: (label: string | RegExp) => ReactTestInstance[];
  press: (label: string | RegExp, index?: number) => Promise<void>;
  type: (label: string, value: string) => Promise<void>;
  submit: (formWith: string) => Promise<void>;
  dialog: () => ReactTestInstance | undefined;
  doc: Doc;
}

async function withAdapter(adapter: Adapter, run: (calls: InternalAxiosRequestConfig[]) => Promise<void>) {
  const original = httpClient.defaults.adapter;
  const calls: InternalAxiosRequestConfig[] = [];
  httpClient.defaults.adapter = async config => { calls.push(config); return adapter(config); };
  try { await run(calls); } finally { httpClient.defaults.adapter = original; }
}

interface MountOptions {
  role: keyof typeof EMAIL;
  store?: MockStore;
  clock?: () => Date;
  /** Sustituye o envuelve la respuesta del backend simulado. */
  wrap?: (inner: Adapter) => Adapter;
}

async function mount(element: React.ReactElement, options: MountOptions, run: (view: View) => Promise<void>) {
  const globals = ['self', 'document'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const doc: Doc = { activeElement: null, visibilityState: 'visible', body: { style: { overflow: '' } } };
  Object.defineProperty(globalThis, 'self', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  const store = options.store ?? withUsagePolicyAccepted(createMockStore(() => NOW));
  const inner = backend(store, options.role);
  const adapter = options.wrap ? options.wrap(inner) : inner;
  let renderer!: ReactTestRenderer;
  await withAdapter(adapter, async calls => {
    try {
      await act(async () => {
        renderer = create(
          <AuthContext.Provider value={session(options.role)}>
            <MessagingClockContext.Provider value={options.clock ?? IN_HOURS}>{element}</MessagingClockContext.Provider>
          </AuthContext.Provider>,
        );
      });
      const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); }); };
      await settle();
      await settle();
      const buttons = (label: string | RegExp) => renderer.root.findAll(node => (node.type === 'button' || node.props.role === 'button')
        && (typeof label === 'string' ? text(node) === label : label.test(text(node))));
      await run({
        renderer, calls, store, settle, doc, buttons,
        text: () => text(renderer.root),
        press: async (label, index = 0) => {
          const node = buttons(label)[index];
          assert.ok(node, `botón ${String(label)}`);
          await act(async () => { node.props.onClick({ preventDefault() {}, stopPropagation() {} }); });
          await settle();
        },
        type: async (label, value) => {
          const node = renderer.root.findAll(n => n.props['aria-label'] === label && typeof n.type === 'string')[0]
            ?? renderer.root.findAll(n => n.props.id === label && typeof n.type === 'string')[0];
          assert.ok(node, `campo ${label}`);
          await act(async () => { node.props.onChange({ target: { value, checked: false } }); });
        },
        submit: async formWith => {
          const form = renderer.root.findAll(n => n.type === 'form' && n.findAll(c => c.props['aria-label'] === formWith || c.props.id === formWith).length > 0)[0];
          assert.ok(form, `formulario con ${formWith}`);
          await act(async () => { await form.props.onSubmit({ preventDefault() {} }); });
          await settle();
        },
        dialog: () => renderer.root.findAll(n => n.props.role === 'dialog' && typeof n.type === 'string')[0],
      });
    } finally {
      if (renderer) await act(async () => { renderer.unmount(); });
      for (const [name, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
    }
  });
}

const sendCalls = (view: View) => view.calls.filter(c => c.method === 'post' && /\/messages$/.test(c.url ?? ''));
const inputValue = (view: View, label: string) => view.renderer.root.findAll(n => n.props['aria-label'] === label && typeof n.type === 'string')[0]?.props.value;
const inputNode = (view: View, label: string) => view.renderer.root.findAll(n => n.props['aria-label'] === label && typeof n.type === 'string')[0];
const body = (config: InternalAxiosRequestConfig) => (typeof config.data === 'string' ? JSON.parse(config.data) : config.data);

// ---------- Docente ----------

test('docente: lista única con sus dos conversaciones, hilo con mensajes, sin ids, ISO ni controles retirados', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    const t = view.text();
    for (const expected of ['Tarea de fracciones', 'Sofía Arias Demo', 'Con alumno', 'Solo apoderado', 'Todas', 'Nueva conversación',
      'Buenos días. Recuerden practicar los ejercicios de fracciones de la página 24.', 'Gracias, profesora. Ana los repasará esta tarde.',
      'Envío de mensajes de 8:00 a 18:00. No se permiten adjuntos.']) assert.ok(t.includes(expected), expected);
    assert.ok(!t.includes('Experimento del laboratorio'), 'conversación de otro docente');
    assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(t), 'sin fechas ISO');
    for (const forbidden of ['DOCENTE', 'APODERADO', 'ESTUDIANTE', 'En línea', 'Alumnos', 'Padres', 'Módulo en construcción']) assert.ok(!t.includes(forbidden), forbidden);
    const titles = view.renderer.root.findAll(n => typeof n.props.title === 'string').map(n => n.props.title);
    for (const forbidden of ['Adjuntar archivo o guía', 'Llamada de voz', 'Videollamada']) assert.ok(!titles.includes(forbidden), forbidden);
    assert.equal(view.renderer.root.findAll(n => n.props['aria-label'] === 'Enviar mensaje').length, 1);
  });
});

test('docente: filtro Todas / Con alumno / Solo apoderado derivado de los participantes', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    const list = () => view.renderer.root.findAll(n => n.type === 'button' && /Con alumno · |Solo apoderado · /.test(text(n))).map(text);
    assert.equal(list().length, 2);
    await view.press('Con alumno');
    assert.equal(list().length, 1);
    assert.ok(list()[0].includes('Tarea de fracciones'));
    await view.press('Solo apoderado');
    assert.equal(list().length, 1);
    assert.ok(list()[0].includes('Sofía Arias Demo'));
    await view.press('Todas');
    assert.equal(list().length, 2);
    await view.type('Buscar conversación', 'zzz');
    assert.ok(view.text().includes('No se encontraron conversaciones con este filtro.'));
  });
});

test('docente: enviar un mensaje lo guarda en el backend, aparece en el hilo y vacía el campo', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    await view.type('Mensaje', '  Nos vemos mañana  ');
    await view.submit('Mensaje');
    const sent = sendCalls(view);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, '/v1/me/conversations/1/messages');
    assert.deepEqual(body(sent[0]), { content: 'Nos vemos mañana' });
    assert.ok(view.text().includes('Nos vemos mañana'));
    assert.equal(inputValue(view, 'Mensaje'), '');
    assert.equal(view.store.messaging.messages.filter(m => m.content === 'Nos vemos mañana').length, 1);
  });
});

test('docente: fuera de horario el campo y el botón se deshabilitan, aparece el aviso y no se envía nada', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE', clock: AFTER_HOURS }, async view => {
    assert.ok(view.text().includes('Fuera del horario de envío (8:00 a 18:00).'));
    assert.equal(inputNode(view, 'Mensaje').props.disabled, true);
    assert.equal(inputNode(view, 'Enviar mensaje').props.disabled, true);
    await view.submit('Mensaje');
    assert.equal(sendCalls(view).length, 0);
    // La lectura sigue disponible.
    assert.ok(view.text().includes('Buenos días. Recuerden practicar'));
  });
});

test('docente: el 409 de horario del backend muestra el mensaje claro y conserva el texto', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  store.messaging.now = AFTER_HOURS;
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store, clock: IN_HOURS }, async view => {
    await view.type('Mensaje', 'Hola a todos');
    await view.submit('Mensaje');
    assert.equal(sendCalls(view).length, 1);
    assert.ok(view.text().includes('Solo puedes enviar mensajes de 8:00 a 18:00. Puedes leer la conversación en cualquier momento.'));
    assert.equal(inputValue(view, 'Mensaje'), 'Hola a todos');
    assert.ok(!view.text().includes('PRIVATE'));
  });
});

test('docente: el 422 del filtro avisa con claridad, no guarda el mensaje y conserva el texto', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    const before = view.store.messaging.messages.length;
    await view.type('Mensaje', `esto es ${MOCK_BLOCKED_TERM}`);
    await view.submit('Mensaje');
    assert.ok(view.text().includes('Tu mensaje no se envió porque contiene palabras no permitidas. Revísalo y vuelve a intentarlo.'));
    assert.equal(inputValue(view, 'Mensaje'), `esto es ${MOCK_BLOCKED_TERM}`);
    assert.equal(view.store.messaging.messages.length, before);
    assert.ok(!view.text().includes('Bloqueado'));
  });
});

test('docente: «Reportar al Director» solo en mensajes ajenos, motivo obligatorio, POST y estado «Reportado»', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    // Hilo 1: 3 mensajes ajenos (apoderado y alumno) de 4; el de la docente no lleva botón (D6).
    const reportButtons = () => view.buttons(/^Reportar al Director$/);
    assert.equal(reportButtons().length, 2);
    assert.equal(view.buttons(/^Registrar incidencia$/).length, 2);
    await view.press('Reportar al Director', 0);
    const dialog = view.dialog();
    assert.ok(dialog);
    assert.equal(dialog.props['aria-modal'], 'true');
    // Sin motivo no se llama al backend.
    await view.submit('reportar-mensaje-motivo');
    assert.ok(view.text().includes('Indica el motivo del reporte.'));
    assert.equal(view.calls.filter(c => /reports$/.test(c.url ?? '')).length, 0);
    assert.equal(view.buttons('Enviar reporte')[0].props.disabled, true);
    await view.type('reportar-mensaje-motivo', '  Lenguaje inapropiado  ');
    assert.ok(view.text().includes('/500 caracteres'));
    await view.submit('reportar-mensaje-motivo');
    const reports = view.calls.filter(c => c.method === 'post' && /\/messages\/\d+\/reports$/.test(c.url ?? ''));
    assert.equal(reports.length, 1);
    assert.deepEqual(body(reports[0]), { reason: 'Lenguaje inapropiado' });
    assert.ok(view.text().includes('Reporte enviado a la Dirección.'));
    await view.press('Cerrar');
    assert.equal(view.dialog(), undefined);
    const reported = view.buttons(/^Reportado$/);
    assert.equal(reported.length, 1);
    assert.equal(reported[0].props.disabled, true);
    assert.equal(view.store.messaging.reports.filter(r => r.reason === 'Lenguaje inapropiado').length, 1);
  });
});

test('docente: el modal de reporte se cierra con Escape y muestra el error del backend sin su message', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: inner => config => (/reports$/.test(config.url ?? '') ? Promise.reject(httpError(config, 404, { error: 'x', message: 'PRIVATE DETAIL', code: 'MESSAGE_NOT_FOUND' })) : inner(config)) }, async view => {
    await view.press('Reportar al Director', 0);
    await view.type('reportar-mensaje-motivo', 'Motivo');
    await view.submit('reportar-mensaje-motivo');
    assert.ok(view.text().includes('El mensaje ya no está disponible.'));
    assert.ok(!view.text().includes('PRIVATE'));
    await act(async () => { view.dialog()!.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
    assert.equal(view.dialog(), undefined);
  });
});

test('docente: «Registrar incidencia» abre el modal con el alumno de la conversación y registra la incidencia real', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    await view.press('Registrar incidencia', 0);
    const dialog = view.dialog();
    assert.ok(dialog);
    assert.ok(text(dialog).includes('Reportar Incidencia Disciplinaria'));
    assert.ok(text(dialog).includes('Alumno de la conversación: Ana Arias Demo'));
    await view.settle();
    const student = view.renderer.root.findByProps({ 'aria-label': 'Estudiante de la incidencia' });
    assert.equal(student.props.value, 501, 'preselecciona la matrícula de Ana por su id');
    await act(async () => { view.renderer.root.findByType('textarea').props.onChange({ target: { value: 'Falta de respeto en el chat' } }); });
    await act(async () => { await view.renderer.root.findAll(n => n.type === 'form' && n.findAll(c => c.type === 'textarea').length > 0)[0].props.onSubmit({ preventDefault() {} }); });
    await view.settle();
    const posts = view.calls.filter(c => c.method === 'post' && c.url === '/v1/teacher/incidents');
    assert.equal(posts.length, 1);
    assert.equal(body(posts[0]).enrollmentId, 501);
    assert.equal(body(posts[0]).location, 'Chat / Canal virtual');
    assert.ok(view.text().includes('Incidencia registrada para Ana Arias Demo.'));
    assert.ok(view.store.incidents.some(i => i.description === 'Falta de respeto en el chat'));
  });
});

test('docente: «Nueva conversación» elige curso y alumno, exige mensaje inicial y crea la conversación', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    await view.press('Nueva conversación');
    const dialog = view.dialog()!;
    assert.ok(dialog);
    assert.ok(text(dialog).includes('Incluir al alumno'));
    assert.equal(dialog.findAllByType('input').find(i => i.props.type === 'checkbox')!.props.checked, true);
    assert.equal(view.buttons('Iniciar conversación')[0].props.disabled, true, 'sin datos ni mensaje inicial');
    const course = view.renderer.root.findByProps({ 'aria-label': 'Curso' });
    assert.deepEqual(course.findAllByType('option').map(text).slice(1), ['Matemática — Primaria 5° A', 'Comunicación — Primaria 5° A']);
    await act(async () => { course.props.onChange({ target: { value: '301' } }); });
    await view.settle();
    const student = view.renderer.root.findByProps({ 'aria-label': 'Alumno' });
    assert.ok(student.findAllByType('option').map(text).some(label => label.startsWith('María Torres Demo')));
    await act(async () => { student.props.onChange({ target: { value: '59' } }); });
    await view.type('nueva-conversacion-mensaje', 'Buenas tardes, quisiera conversar sobre el avance de María.');
    await view.submit('nueva-conversacion-mensaje');
    // María no tiene apoderado con cuenta: el backend lo rechaza y el formulario sigue abierto con el texto.
    assert.ok(view.text().includes('El alumno no tiene un apoderado principal con cuenta activa.'));
    assert.ok(view.dialog());
    await act(async () => { student.props.onChange({ target: { value: '57' } }); });
    await view.type('nueva-conversacion-asunto', '  Avance del bimestre  ');
    await view.submit('nueva-conversacion-mensaje');
    const posts = view.calls.filter(c => c.method === 'post' && c.url === '/v1/me/conversations');
    assert.equal(posts.length, 2);
    assert.deepEqual(body(posts[1]), { studentId: 57, subject: 'Avance del bimestre', includeStudent: true, initialMessage: 'Buenas tardes, quisiera conversar sobre el avance de María.' });
    assert.equal('teacherId' in body(posts[1]), false, 'el docente no envía teacherId');
    assert.equal(view.dialog(), undefined);
    assert.equal(view.store.messaging.conversations.length, 4);
    assert.ok(view.text().includes('Buenas tardes, quisiera conversar sobre el avance de María.'));
  });
});

test('docente: un alumno sin cuenta exige desmarcar «Incluir al alumno»', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE' }, async view => {
    await view.press('Nueva conversación');
    await act(async () => { view.renderer.root.findByProps({ 'aria-label': 'Curso' }).props.onChange({ target: { value: '301' } }); });
    await view.settle();
    await act(async () => { view.renderer.root.findByProps({ 'aria-label': 'Alumno' }).props.onChange({ target: { value: '61' } }); });
    await view.type('nueva-conversacion-mensaje', 'Hola');
    await view.submit('nueva-conversacion-mensaje');
    assert.ok(view.text().includes('El alumno no tiene una cuenta activa; desmarca "Incluir al alumno".'));
    const check = view.dialog()!.findAllByType('input').find(i => i.props.type === 'checkbox')!;
    await act(async () => { check.props.onChange({ target: { checked: false } }); });
    await view.submit('nueva-conversacion-mensaje');
    assert.equal(view.dialog(), undefined);
    const created = view.store.messaging.conversations.at(-1)!;
    assert.deepEqual(created.participants.map(p => p.role), ['DOCENTE', 'APODERADO']);
  });
});

test('docente: fuera de horario «Nueva conversación» queda deshabilitada con el aviso', async () => {
  await mount(<VistaChatDocente />, { role: 'DOCENTE', clock: AFTER_HOURS }, async view => {
    await view.press('Nueva conversación');
    assert.equal(view.buttons('Iniciar conversación')[0].props.disabled, true);
    assert.ok(text(view.dialog()!).includes('Fuera del horario de envío'));
  });
});

// ---------- Estados ----------

test('estados: vacío, error 500 con Reintentar, 403 sin Reintentar y carga', async () => {
  const empty = withUsagePolicyAccepted(createMockStore(() => NOW));
  empty.messaging.conversations = [];
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store: empty }, async view => {
    assert.ok(view.text().includes('Todavía no tienes conversaciones.'));
    assert.ok(view.text().includes('Selecciona una conversación para continuar'));
  });
  let failing = true;
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: inner => config => (failing && config.url === '/v1/me/conversations' ? Promise.reject(httpError(config, 500)) : inner(config)) }, async view => {
    assert.ok(view.text().includes('No se pudieron cargar las conversaciones. Intenta nuevamente.'));
    assert.ok(!view.text().includes('PRIVATE'));
    failing = false;
    await view.press('Reintentar');
    assert.ok(view.text().includes('Tarea de fracciones'));
  });
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: () => config => Promise.reject(httpError(config, 403)) }, async view => {
    assert.ok(view.text().includes('No tienes permiso para esta acción.'));
    assert.equal(view.buttons('Reintentar').length, 0);
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: inner => async config => { if (config.url === '/v1/me/conversations') await gate; return inner(config); } }, async view => {
    assert.ok(view.renderer.root.findAll(n => typeof n.props.className === 'string' && n.props.className.includes('animate-pulse')).length > 0, 'esqueleto de carga');
    release();
    await view.settle();
    assert.ok(view.text().includes('Tarea de fracciones'));
  });
});

test('estados del hilo: error con Reintentar y 403 de la conversación', async () => {
  let failing = true;
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: inner => config => (failing && /\/v1\/me\/conversations\/1\/messages/.test(config.url ?? '') ? Promise.reject(httpError(config, 500)) : inner(config)) }, async view => {
    assert.ok(view.text().includes('No se pudieron cargar los mensajes. Intenta nuevamente.'));
    failing = false;
    await view.press('Reintentar');
    assert.ok(view.text().includes('Buenos días. Recuerden practicar'));
  });
  await mount(<VistaChatDocente />, { role: 'DOCENTE', wrap: inner => config => (/\/v1\/me\/conversations\/1$/.test(config.url ?? '') ? Promise.reject(httpError(config, 403, { error: 'x', message: 'PRIVATE', code: 'CONVERSATION_ACCESS_DENIED' })) : inner(config)) }, async view => {
    assert.ok(view.text().includes('No tienes permiso para esta acción.'));
    assert.ok(!view.text().includes('PRIVATE'));
  });
});

test('«Cargar anteriores» pide la página siguiente y antepone los mensajes más antiguos', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const base = store.messaging.messages.find(m => m.conversationId === 1)!;
  for (let i = 0; i < 22; i++) {
    store.messaging.messages.push({ ...base, id: 500 + i, content: `Mensaje de relleno ${i}`, sentAt: new Date(NOW.getTime() - (400 - i) * 3_600_000).toISOString() });
  }
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store }, async view => {
    assert.ok(!view.text().includes('Mensaje de relleno 0'));
    assert.ok(view.text().includes('Mensaje de relleno 21'));
    await view.press('Cargar anteriores');
    assert.ok(view.text().includes('Mensaje de relleno 0'));
    const calls = view.calls.filter(c => /\/conversations\/1\/messages$/.test(c.url ?? '') && c.method === 'get');
    assert.deepEqual(calls.map(c => c.params.page), [0, 1]);
    const t = view.text();
    assert.ok(t.indexOf('Mensaje de relleno 0') < t.indexOf('Mensaje de relleno 21'), 'orden ascendente');
    assert.equal(view.buttons('Cargar anteriores').length, 0);
  });
});

// ---------- Apoderado ----------

test('apoderado: lista de sus tres conversaciones, hilo, envío y «Reportar» solo en mensajes ajenos', async () => {
  await mount(<ChatPadre />, { role: 'APODERADO' }, async view => {
    const t = view.text();
    for (const expected of ['Tarea de fracciones', 'Sofía Arias Demo', 'Experimento del laboratorio', 'Nueva conversación', 'Docentes a Cargo']) assert.ok(t.includes(expected), expected);
    for (const forbidden of ['Matemáticas', 'Prof. Luis Vega', 'En línea', 'Desconectado']) assert.ok(!t.includes(forbidden), forbidden);
    // Hilo 1: 4 mensajes, 1 propio (Elena) → 3 con «Reportar».
    assert.equal(view.buttons(/^Reportar$/).length, 3);
    await view.type('Mensaje', 'Gracias por la información');
    await view.submit('Mensaje');
    assert.ok(view.text().includes('Gracias por la información'));
    assert.equal(view.buttons(/^Reportar$/).length, 3, 'el mensaje propio no se puede reportar');
    await view.press(/^Reportar$/, 0);
    await view.type('reportar-mensaje-motivo', 'No corresponde');
    await view.submit('reportar-mensaje-motivo');
    await view.press('Cerrar');
    assert.equal(view.buttons(/^Reportado$/).length, 1);
    assert.equal(view.buttons(/^Reportar$/).length, 2);
  });
});

test('apoderado: otra conversación se abre desde la lista', async () => {
  await mount(<ChatPadre />, { role: 'APODERADO' }, async view => {
    await view.press(/Experimento del laboratorio/);
    assert.ok(view.text().includes('Recuerden traer el material del experimento el jueves.'));
    assert.ok(view.text().includes('Luis Arias Demo'));
  });
});

test('apoderado: «Nueva conversación» elige hijo y docente, y crea la conversación con teacherId', async () => {
  await mount(<ChatPadre />, { role: 'APODERADO' }, async view => {
    await view.press('Nueva conversación');
    const child = view.renderer.root.findByProps({ 'aria-label': 'Hijo' });
    assert.deepEqual(child.findAllByType('option').map(text).slice(1), ['Ana Arias Demo', 'Luis Arias Demo', 'Sofía Arias Demo']);
    assert.equal(view.renderer.root.findByProps({ 'aria-label': 'Docente' }).props.disabled, true, 'sin hijo no hay docentes');
    await act(async () => { child.props.onChange({ target: { value: '57' } }); });
    await view.settle();
    const teacher = view.renderer.root.findByProps({ 'aria-label': 'Docente' });
    assert.deepEqual(teacher.findAllByType('option').map(text).slice(1), ['Carlos Huamán Demo — Ciencia y Tecnología', 'Rosa Quispe Demo — Comunicación, Matemática']);
    assert.ok(view.calls.some(c => c.url === '/v1/guardian/students/57/teachers'));
    await act(async () => { teacher.props.onChange({ target: { value: '201' } }); });
    await view.type('nueva-conversacion-mensaje', 'Buenos días profesora');
    await view.submit('nueva-conversacion-mensaje');
    const post = view.calls.find(c => c.method === 'post' && c.url === '/v1/me/conversations')!;
    assert.deepEqual(body(post), { studentId: 57, teacherId: 201, includeStudent: true, initialMessage: 'Buenos días profesora' });
    assert.equal(view.dialog(), undefined);
    assert.ok(view.text().includes('Buenos días profesora'));
    assert.equal(view.store.messaging.conversations.length, 4);
  });
});

test('apoderado: un hijo sin docentes disponibles muestra el vacío y no permite continuar', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  for (const sc of store.sectionCourses) sc.teacherId = null;
  await mount(<ChatPadre />, { role: 'APODERADO', store }, async view => {
    await view.press('Nueva conversación');
    await act(async () => { view.renderer.root.findByProps({ 'aria-label': 'Hijo' }).props.onChange({ target: { value: '57' } }); });
    await view.settle();
    assert.ok(view.text().includes('Este alumno no tiene docentes disponibles para mensajería.'));
    assert.equal(view.renderer.root.findByProps({ 'aria-label': 'Docente' }).props.disabled, true);
    assert.equal(view.buttons('Iniciar conversación')[0].props.disabled, true);
  });
});

test('apoderado: el fallo de la lista de docentes muestra su mensaje', async () => {
  await mount(<ChatPadre />, { role: 'APODERADO', wrap: inner => config => (/\/teachers$/.test(config.url ?? '') ? Promise.reject(httpError(config, 403, { error: 'x', message: 'PRIVATE', code: 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT' })) : inner(config)) }, async view => {
    await view.press('Nueva conversación');
    await act(async () => { view.renderer.root.findByProps({ 'aria-label': 'Hijo' }).props.onChange({ target: { value: '58' } }); });
    await view.settle();
    assert.ok(view.text().includes('Solo el apoderado principal puede iniciar conversaciones.'));
    assert.ok(!view.text().includes('PRIVATE'));
  });
});

// ---------- Alumno y hilo compartido ----------

test('alumno: ve solo su conversación compartida, responde, reporta y no puede iniciar conversaciones', async () => {
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE' }, async view => {
    const t = view.text();
    assert.ok(t.includes('Tarea de fracciones'));
    assert.ok(!t.includes('Experimento del laboratorio') && !t.includes('Sofía Arias Demo'));
    assert.equal(view.buttons('Nueva conversación').length, 0);
    for (const forbidden of ['3 mensajes nuevos', 'Docentes Asignados', 'En línea', 'Docente Tutor']) assert.ok(!t.includes(forbidden), forbidden);
    assert.ok(t.includes('Envío de mensajes de 8:00 a 18:00. No se permiten adjuntos.'));
    // Mensajes de Rosa y Elena son ajenos (2); el de Ana es propio.
    assert.equal(view.buttons(/^Reportar$/).length, 3);
    await view.type('Mensaje', 'Entendido, gracias');
    await view.submit('Mensaje');
    assert.ok(view.text().includes('Entendido, gracias'));
    await view.press(/^Reportar$/, 0);
    await view.type('reportar-mensaje-motivo', 'Motivo del alumno');
    await view.submit('reportar-mensaje-motivo');
    assert.ok(view.text().includes('Reporte enviado a la Dirección.'));
    assert.equal(view.calls.filter(c => c.method === 'post' && c.url === '/v1/me/conversations').length, 0);
  });
});

test('alumno: fuera de horario no puede escribir y el 422 conserva su texto', async () => {
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE', clock: AFTER_HOURS }, async view => {
    assert.equal(inputNode(view, 'Mensaje').props.disabled, true);
    assert.ok(view.text().includes('Fuera del horario de envío'));
  });
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE' }, async view => {
    await view.type('Mensaje', `hola ${MOCK_BLOCKED_TERM}`);
    await view.submit('Mensaje');
    assert.ok(view.text().includes('palabras no permitidas'));
    assert.equal(inputValue(view, 'Mensaje'), `hola ${MOCK_BLOCKED_TERM}`);
  });
});

test('hilo compartido: lo que escribe el apoderado lo ve el alumno y viceversa (mismo backend simulado)', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  await mount(<ChatPadre />, { role: 'APODERADO', store }, async view => {
    await view.type('Mensaje', 'Mensaje de la mamá para todos');
    await view.submit('Mensaje');
  });
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE', store }, async view => {
    assert.ok(view.text().includes('Mensaje de la mamá para todos'));
    await view.type('Mensaje', 'Respuesta de Ana');
    await view.submit('Mensaje');
  });
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store }, async view => {
    assert.ok(view.text().includes('Mensaje de la mamá para todos'));
    assert.ok(view.text().includes('Respuesta de Ana'));
  });
});

// ---------- Permisos ----------

test('permisos: docente y apoderado ven «Nueva conversación»; el alumno no', async () => {
  const seen: Record<string, number> = {};
  for (const [role, element] of [['DOCENTE', <VistaChatDocente key="d" />], ['APODERADO', <ChatPadre key="p" />], ['ESTUDIANTE', <VistaMensajesAlumno key="a" />]] as const) {
    await mount(element, { role }, async view => { seen[role] = view.buttons('Nueva conversación').length; });
  }
  assert.deepEqual(seen, { DOCENTE: 1, APODERADO: 1, ESTUDIANTE: 0 });
});

test('un rol sin permiso de lectura no consulta el backend', async () => {
  const globals = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null, visibilityState: 'visible' } });
  let renderer!: ReactTestRenderer;
  try {
    await withAdapter(config => { throw httpError(config, 500); }, async calls => {
      await act(async () => { renderer = create(<AuthContext.Provider value={session('ADMINISTRADOR')}><VistaMensajesAlumno /></AuthContext.Provider>); });
      assert.deepEqual(calls, []);
      assert.ok(text(renderer.root).includes('No tienes permiso para esta acción.'));
      await act(async () => { renderer.unmount(); });
    });
  } finally { if (globals) Object.defineProperty(globalThis, 'document', globals); else Reflect.deleteProperty(globalThis, 'document'); }
});

// ---------- Sondeo (D4) ----------

function Probe({ pollMs, onState }: { pollMs: number; onState: (rows: number, messages: number) => void }) {
  const list = useConversations(true, 'DOCENTE', pollMs);
  const thread = useConversationThread(1, true, 'DOCENTE', pollMs);
  onState(list.rows.length, thread.messages.length);
  return null;
}

test('sondeo: la lista y el hilo se refrescan con la pestaña visible y se detienen al ocultarla y al desmontar', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  await mount(<Probe pollMs={25} onState={() => {}} />, { role: 'DOCENTE', store }, async view => {
    const lists = () => view.calls.filter(c => c.url === '/v1/me/conversations').length;
    const threads = () => view.calls.filter(c => /\/conversations\/1\/messages$/.test(c.url ?? '')).length;
    const base = { lists: lists(), threads: threads() };
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 120)); });
    assert.ok(lists() > base.lists, 'la lista sondea');
    assert.ok(threads() > base.threads, 'el hilo sondea');
    // Un mensaje nuevo llega por el sondeo.
    const reference = store.messaging.messages[0];
    store.messaging.messages.push({ ...reference, id: 900, conversationId: 1, content: 'Mensaje llegado por sondeo', sentAt: NOW.toISOString() });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
    // Pestaña oculta: no hay más peticiones.
    view.doc.visibilityState = 'hidden';
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    const frozen = { lists: lists(), threads: threads() };
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 120)); });
    assert.equal(lists(), frozen.lists);
    assert.equal(threads(), frozen.threads);
    view.doc.visibilityState = 'visible';
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 80)); });
    assert.ok(lists() > frozen.lists, 'al volver a verse, sondea de nuevo');
  });
});

test('sondeo: el hilo incorpora mensajes nuevos y al desmontar se limpian el intervalo y las peticiones en curso', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const seen: number[] = [];
  const signals: AbortSignal[] = [];
  let slow = false;
  await mount(<Probe pollMs={20} onState={(_rows, messages) => { seen.push(messages); }} />, {
    role: 'DOCENTE', store,
    wrap: inner => async config => {
      if (config.signal) signals.push(config.signal as AbortSignal);
      if (slow) await new Promise(resolve => setTimeout(resolve, 200));
      return inner(config);
    },
  }, async view => {
    assert.equal(seen.at(-1), 4);
    store.messaging.messages.push({ ...store.messaging.messages[0], id: 901, conversationId: 1, content: 'Nuevo', sentAt: NOW.toISOString() });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 80)); });
    assert.equal(seen.at(-1), 5);
    slow = true;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    const before = view.calls.length;
    await act(async () => { view.renderer.unmount(); });
    assert.ok(signals.some(s => s.aborted), 'las peticiones en curso se abortan');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(view.calls.length, before, 'sin peticiones después de desmontar');
    view.renderer = create(<div />);
  });
});

// ---------- Backend simulado ----------

test('mock: paginación descendente, ids ajenos e inexistentes, rol sin permiso y docentes del apoderado', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const run = async (role: keyof typeof EMAIL, fn: () => Promise<void>) => withAdapter(backend(store, role), async () => { await fn(); });
  const status = async (promise: Promise<unknown>) => { try { await promise; return 200; } catch (error) { assert.ok(isAxiosError(error)); return error.response?.status ?? 0; } };
  const code = async (promise: Promise<unknown>) => { try { await promise; return null; } catch (error) { return isAxiosError(error) ? (error.response?.data as { code?: string }).code ?? null : null; } };
  await run('APODERADO', async () => {
    const first = await messagingService.list({ page: 0, size: 2 });
    assert.equal(first.totalElements, 3);
    assert.equal(first.totalPages, 2);
    assert.deepEqual(first.content.map(c => c.id), [1, 2], 'por última actividad descendente');
    assert.deepEqual((await messagingService.list({ page: 1, size: 2 })).content.map(c => c.id), [3]);
    const messages = await messagingService.messages(1, { page: 0, size: 3 });
    const stamps = messages.content.map(m => m.sentAt);
    assert.deepEqual(stamps, [...stamps].sort().reverse(), 'sentAt descendente');
    assert.equal(messages.totalElements, 4);
    assert.equal(await code(messagingService.detail(999)), 'CONVERSATION_NOT_FOUND');
    assert.equal(await code(messagingService.messages(999)), 'CONVERSATION_NOT_FOUND');
    assert.equal(await code(messagingService.report(1, 999, 'Motivo')), 'MESSAGE_NOT_FOUND');
    assert.equal(await code(httpClient.get('/v1/me/conversations/0')), 'MESSAGING_VALIDATION_ERROR');
    assert.equal(await code(httpClient.get('/v1/me/conversations', { params: { size: 101 } })), 'MESSAGING_VALIDATION_ERROR');
    assert.deepEqual((await messagingService.guardianStudentTeachers(58)).map(t => t.fullName), ['Carlos Huamán Demo']);
    assert.equal(await code(messagingService.guardianStudentTeachers(59)), 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT');
    assert.equal(await status(messagingService.guardianStudentTeachers(59)), 403);
    assert.equal(await code(messagingService.create({ studentId: 57, initialMessage: 'Hola' })), 'MESSAGING_VALIDATION_ERROR', 'el apoderado debe indicar teacherId');
    assert.equal(await code(messagingService.create({ studentId: 59, teacherId: 201, initialMessage: 'Hola' })), 'GUARDIAN_NOT_PRIMARY_FOR_STUDENT');
    assert.equal(await code(messagingService.create({ studentId: 58, teacherId: 201, includeStudent: false, initialMessage: 'Hola' })), 'TEACHER_NOT_ASSIGNED_TO_SECTION');
  });
  await run('DOCENTE', async () => {
    assert.equal((await messagingService.list()).totalElements, 2);
    assert.equal(await code(messagingService.detail(3)), 'CONVERSATION_ACCESS_DENIED', 'una conversación ajena existe pero no es suya');
    assert.equal(await status(messagingService.send(3, 'Hola')), 403);
    assert.equal(await status(messagingService.guardianStudentTeachers(57)), 403, 'el endpoint de docentes es solo del apoderado');
    assert.equal(await code(messagingService.create({ studentId: 58, includeStudent: false, initialMessage: 'Hola' })), 'TEACHER_NOT_ASSIGNED_TO_SECTION');
  });
  await run('ESTUDIANTE', async () => {
    assert.equal(await status(messagingService.create({ studentId: 57, initialMessage: 'Hola' })), 403);
    assert.equal(await code(messagingService.create({ studentId: 57, initialMessage: 'Hola' })), null, '403 de rol sin code');
    assert.equal(await status(messagingService.guardianStudentTeachers(57)), 403);
    assert.equal((await messagingService.list()).totalElements, 1);
  });
  store.messaging.now = AFTER_HOURS;
  await run('APODERADO', async () => {
    assert.equal(await code(messagingService.send(1, 'Hola')), 'MESSAGING_OUTSIDE_HOURS');
    assert.equal(await code(messagingService.create({ studentId: 57, teacherId: 201, initialMessage: 'Hola' })), 'MESSAGING_OUTSIDE_HOURS');
    assert.equal((await messagingService.messages(1)).content.length, 4, 'la lectura sigue disponible fuera de horario');
    assert.equal(await code(messagingService.guardianStudentTeachers(57).then(() => Promise.reject(httpError({} as InternalAxiosRequestConfig, 500)))), null);
  });
});

test('mock: todas las rutas de mensajería declaran los roles de la matriz del backend', () => {
  const matriz = cargarMatriz();
  const shape = (ruta: string) => ruta.split('/').map(s => (s.startsWith(':') || s.startsWith('{') ? '*' : s)).join('/');
  const byKey = new Map(matriz.endpoints.map(e => [`${e.metodo} ${shape(e.ruta)}`, e]));
  const routes = MOCK_ROUTES.filter(r => r.pattern.startsWith('/v1/me/conversations') || /^\/v1\/guardian\/students\/:studentId\/teachers$/.test(r.pattern));
  assert.equal(routes.length, 7);
  for (const route of routes) {
    const entry = byKey.get(`${route.method} ${shape(`/api${route.pattern}`)}`);
    assert.ok(entry, `${route.method} ${route.pattern} no está en la matriz`);
    assert.deepEqual([...(route.roles ?? [])].sort(), [...entry.roles].sort(), `${route.method} ${route.pattern}`);
  }
});

// ---------- I-1: «Reportado» solo para quien reportó (FRONT #187, seguridad) ----------

const openReport = (store: ReturnType<typeof createMockStore>, messageId: number, conversationId: number, reportedByUserId: number): void => {
  store.messaging.reports.push({
    id: store.messaging.nextId(), messageId, conversationId, reportedByUserId, reason: 'Motivo ficticio', status: 'OPEN',
    createdAt: '2026-11-02T15:00:00.000Z', resolvedByUserId: null, resolutionReason: null, resolvedAt: null,
  });
};

test('docente: un reporte ajeno no pinta «Reportado»; tras reportar sí, al recargar el denunciante lo sigue viendo y deja de verse al resolverse', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const guardianMessage = store.messaging.messages.find(m => m.conversationId === 1 && m.senderRole === 'APODERADO')!;
  openReport(store, guardianMessage.id, 1, 970);
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store }, async view => {
    assert.equal(view.buttons(/^Reportado$/).length, 0);
    const available = view.buttons(/^Reportar al Director$/);
    assert.equal(available.length, 2);
    assert.ok(available.every(b => b.props.disabled !== true));
    await view.press('Reportar al Director', 0);
    await view.type('reportar-mensaje-motivo', 'Motivo');
    await view.submit('reportar-mensaje-motivo');
    await view.press('Cerrar');
    assert.equal(view.buttons(/^Reportado$/).length, 1);
    assert.equal(view.buttons(/^Reportado$/)[0].props.disabled, true);
  });
  // Una vista nueva (recarga): el backend responde reportedByMe para el denunciante, que sigue viendo «Reportado» en su mensaje.
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store }, async view => {
    assert.equal(view.buttons(/^Reportado$/).length, 1);
    assert.equal(view.buttons(/^Reportar al Director$/).length, 1);
  });
  // Resuelto el reporte propio, el botón vuelve a estar disponible.
  for (const report of store.messaging.reports) report.status = 'RESOLVED';
  await mount(<VistaChatDocente />, { role: 'DOCENTE', store }, async view => {
    assert.equal(view.buttons(/^Reportado$/).length, 0);
    assert.equal(view.buttons(/^Reportar al Director$/).length, 2);
  });
});

test('apoderado y alumno: los reportes abiertos de otros participantes no pintan «Reportado»', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  for (const m of store.messaging.messages) openReport(store, m.id, m.conversationId, 960);
  await mount(<ChatPadre />, { role: 'APODERADO', store }, async view => { assert.equal(view.buttons(/^Reportado$/).length, 0); });
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE', store }, async view => { assert.equal(view.buttons(/^Reportado$/).length, 0); });
});

// ---------- B2: «Actualizar» del alumno ----------

test('alumno: «Actualizar» refresca la lista y el hilo abierto', async () => {
  await mount(<VistaMensajesAlumno />, { role: 'ESTUDIANTE' }, async view => {
    const base = view.store.messaging.messages.find(m => m.conversationId === 1)!;
    view.store.messaging.messages.push({ ...base, id: 9001, content: 'Mensaje llegado después', sentAt: '2026-11-02T15:00:00.000Z', senderRole: 'DOCENTE' });
    assert.ok(!view.text().includes('Mensaje llegado después'));
    const lists = () => view.calls.filter(c => c.method === 'get' && c.url === '/v1/me/conversations').length;
    const threads = () => view.calls.filter(c => c.method === 'get' && c.url === '/v1/me/conversations/1/messages').length;
    const [listBefore, threadBefore] = [lists(), threads()];
    await view.press('Actualizar');
    assert.equal(lists(), listBefore + 1);
    assert.equal(threads(), threadBefore + 1);
    assert.ok(view.text().includes('Mensaje llegado después'));
  });
});

// ---------- M-2: docentes del apoderado condicionados por permiso ----------

test('nueva conversación en modo apoderado: sin el permiso conversation.teachers no se piden los docentes', async () => {
  const store = withUsagePolicyAccepted(createMockStore(() => NOW));
  const guardianBackend = backend(store, 'APODERADO');
  await mount(<ModalNuevaConversacion open mode="GUARDIAN" onClose={() => {}} onCreated={() => {}} />, {
    role: 'DOCENTE', store, wrap: inner => config => (/\/guardian\/students$/.test(config.url ?? '') ? guardianBackend(config) : inner(config)),
  }, async view => {
    const child = view.renderer.root.findByProps({ 'aria-label': 'Hijo' });
    await act(async () => { child.props.onChange({ target: { value: '57' } }); });
    await view.settle();
    assert.equal(view.calls.filter(c => /\/teachers$/.test(c.url ?? '')).length, 0);
  });
});
