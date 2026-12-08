import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance } from 'react-test-renderer';
import { useDialog } from '../src/hooks/useDialog';
import { defaultMessagingClock } from '../src/hooks/useSendingHours';
import { limaToday } from '../src/lib/limaClock';
import { ModalReportarMensaje } from '../src/components/mensajeria/ModalReportarMensaje';

// FRONT #187: foco de los diálogos y reloj de la mensajería. Datos ficticios, sin red.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface FakeNode { name: string; autofocus?: boolean; disabled?: boolean; focus: () => void; tabIndex?: number }

/** DOM mínimo: lo que `useDialog` consulta del contenedor del diálogo. */
function fakeRoot(children: Array<Pick<FakeNode, 'name' | 'autofocus' | 'disabled'>>, focused: string[]) {
  const nodes: FakeNode[] = children.map(child => ({ ...child, focus: () => { focused.push(child.name); } }));
  const root = {
    name: 'root', tabIndex: 0, focus: () => { focused.push('root'); },
    querySelector: (selector: string) => {
      assert.equal(selector, '[data-autofocus]:not([disabled])');
      return nodes.find(n => n.autofocus && !n.disabled) ?? null;
    },
    querySelectorAll: () => nodes.filter(n => !n.disabled),
  };
  return root;
}

function Harness({ onClose }: { onClose: () => void }) {
  const { ref, onKeyDown } = useDialog(onClose);
  return <div ref={ref} onKeyDown={onKeyDown} />;
}

async function mountDialog(children: Parameters<typeof fakeRoot>[0], onClose: () => void) {
  const focused: string[] = [];
  const root = fakeRoot(children, focused);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null } });
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(<Harness onClose={onClose} />, { createNodeMock: () => root }); });
  const restore = async () => {
    await act(async () => { renderer.unmount(); });
    if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document');
  };
  return { focused, root, div: renderer.root.findByType('div'), restore };
}

test('useDialog: un data-autofocus deshabilitado no recibe el foco; pasa al primer enfocable', async () => {
  const closed: number[] = [];
  const { focused, restore } = await mountDialog([
    { name: 'cerrar' }, { name: 'select', autofocus: true, disabled: true }, { name: 'asunto' },
  ], () => closed.push(1));
  assert.deepEqual(focused, ['cerrar']);
  await restore();
});

test('useDialog: con un data-autofocus habilitado, ese recibe el foco', async () => {
  const { focused, restore } = await mountDialog([{ name: 'cerrar' }, { name: 'select', autofocus: true }], () => {});
  assert.deepEqual(focused, ['select']);
  await restore();
});

test('useDialog: sin enfocables el foco va al contenedor (tabIndex -1), Tab no escapa y Escape cierra', async () => {
  let closed = 0;
  const { focused, root, div, restore } = await mountDialog([{ name: 'a', disabled: true }], () => { closed += 1; });
  assert.deepEqual(focused, ['root']);
  assert.equal(root.tabIndex, -1);
  let prevented = 0;
  await act(async () => { div.props.onKeyDown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented += 1; } }); });
  assert.equal(prevented, 1);
  assert.deepEqual(focused, ['root', 'root']);
  await act(async () => { div.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
  assert.equal(closed, 1);
  await restore();
});

test('useDialog: Shift+Tab con el contenedor activo lleva el foco al último y no deja salir', async () => {
  const { focused, root, div, restore } = await mountDialog([{ name: 'a' }, { name: 'b' }], () => {});
  (globalThis.document as unknown as { activeElement: unknown }).activeElement = root;
  let prevented = 0;
  await act(async () => { div.props.onKeyDown({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented += 1; } }); });
  assert.equal(prevented, 1);
  assert.equal(focused[focused.length - 1], 'b');
  await restore();
});

test('reporte: tras «Reporte enviado» el foco pasa a «Cerrar» y Escape sigue cerrando', async () => {
  const focused: string[] = [];
  const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null } });
  const root = fakeRoot([], focused);
  let closed = 0;
  let renderer!: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(
      <ModalReportarMensaje message={{ id: 9, senderName: 'Elena Arias Demo', text: 'Hola', timeLabel: '02/11/2026 10:00' }}
        onClose={() => { closed += 1; }} onSubmit={async () => null} />,
      { createNodeMock: element => (element.type === 'button' ? { focus: () => { focused.push('cerrar'); } } : root) },
    );
  });
  try {
    const field = (): ReactTestInstance => renderer.root.findByProps({ id: 'reportar-mensaje-motivo' });
    await act(async () => { field().props.onChange({ target: { value: 'Motivo' } }); });
    const form = renderer.root.findByType('form');
    focused.length = 0;
    await act(async () => { await form.props.onSubmit({ preventDefault() {} }); });
    assert.deepEqual(focused, ['cerrar']);
    const dialog = renderer.root.findAll(n => n.props.role === 'dialog' && typeof n.type === 'string')[0];
    await act(async () => { dialog.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); });
    assert.equal(closed, 1);
  } finally {
    await act(async () => { renderer.unmount(); });
    if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc); else Reflect.deleteProperty(globalThis, 'document');
  }
});

async function withMode<T>(mode: string, run: () => T): Promise<T> {
  const previous = process.env.NEXT_PUBLIC_APP_MODE;
  const previousMocks = process.env.NEXT_PUBLIC_USE_MOCKS;
  process.env.NEXT_PUBLIC_APP_MODE = mode;
  delete process.env.NEXT_PUBLIC_USE_MOCKS;
  try { return run(); } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_MODE; else process.env.NEXT_PUBLIC_APP_MODE = previous;
    if (previousMocks !== undefined) process.env.NEXT_PUBLIC_USE_MOCKS = previousMocks;
  }
}

test('reloj de mensajería: en MOCK son las 10:00 de Lima de hoy; en LOCAL y PRODUCTION es la hora real', async () => {
  const mock = await withMode('MOCK', () => defaultMessagingClock());
  assert.equal(mock.toISOString(), new Date(`${limaToday()}T10:00:00-05:00`).toISOString());
  for (const mode of ['LOCAL', 'PRODUCTION']) {
    const before = Date.now();
    const value = await withMode(mode, () => defaultMessagingClock());
    assert.ok(value.getTime() >= before && value.getTime() <= Date.now() + 5, `${mode}: hora real`);
  }
});

test('useDialog: con el foco en un elemento fuera de la lista, Tab va al primero y Shift+Tab al último', async () => {
  const { focused, div, restore } = await mountDialog([{ name: 'a' }, { name: 'b' }], () => {});
  (globalThis.document as unknown as { activeElement: unknown }).activeElement = { name: 'titulo' };
  let prevented = 0;
  const press = (shiftKey: boolean) => div.props.onKeyDown({ key: 'Tab', shiftKey, preventDefault: () => { prevented += 1; } });
  await act(async () => { press(true); });
  assert.equal(focused[focused.length - 1], 'b');
  await act(async () => { press(false); });
  assert.equal(focused[focused.length - 1], 'a');
  assert.equal(prevented, 2);
  await restore();
});
