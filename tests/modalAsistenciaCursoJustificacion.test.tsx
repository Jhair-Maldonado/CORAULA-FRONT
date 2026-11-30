import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AxiosError, type AxiosResponse } from 'axios';
import ModalAsistenciaCurso from '../feature/docente/vistas/cursos/ModalAsistenciaCurso';
import httpClient from '../src/services/httpClient';
import type { TeacherAttendanceResponse, TeacherAttendanceStatus } from '../src/types/teacherAttendanceApi';
import type { JustificationStatus } from '../src/types/guardianAttendanceApi';

// FRONT #169: etiqueta de justificación y fila bloqueada en el modal «Registrar asistencia». Datos ficticios.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const APPROVED_MESSAGE = 'La asistencia tiene una justificación aprobada; su corrección la realiza Dirección por contingencia';
const text = (node: ReactTestInstance): string => node.children.map(c => typeof c === 'string' ? c : text(c)).join('');
const NAMES = ['Ana Arias', 'Beto Ríos', 'Carla Soto', 'Diego Paz'];

function session(rows: [TeacherAttendanceStatus | null, JustificationStatus | null][]): TeacherAttendanceResponse {
  return {
    sectionCourseId: 10, courseName: 'Ciencias', grade: 1, sectionName: 'A', date: '2026-10-29',
    sessions: [{
      scheduleId: 99, startTime: '08:00', endTime: '09:30', classroom: 'Aula 1', totalStudents: rows.length, presentCount: 0, lateCount: 0, absenceCount: 0, pendingCount: 0,
      students: rows.map(([status, justificationStatus], i) => ({ enrollmentId: 101 + i, studentId: 1 + i, studentCode: `E${101 + i}`, fullName: NAMES[i], attendanceId: status ? 500 + i : null, status, justificationStatus }))
    }]
  };
}

interface Server { rows: () => [TeacherAttendanceStatus | null, JustificationStatus | null][]; put?: () => Error | { status: number } }

async function withModal(server: Server, run: (r: ReactTestRenderer, calls: { method?: string; url?: string; data?: unknown }[]) => Promise<void>) {
  const original = httpClient.defaults.adapter;
  const calls: { method?: string; url?: string; data?: unknown }[] = [];
  httpClient.defaults.adapter = async config => {
    calls.push({ method: config.method?.toUpperCase(), url: config.url, data: config.data ? JSON.parse(config.data as string) : undefined });
    if (config.url?.endsWith('/students')) return { data: server.rows().map(([, ], i) => ({ enrollmentId: 101 + i, studentId: 1 + i, studentCode: `E${101 + i}`, fullName: NAMES[i] })), status: 200, statusText: 'OK', headers: {}, config } as AxiosResponse;
    if (config.method === 'put') {
      const reply = server.put?.() ?? { status: 204 };
      if (reply instanceof Error) throw reply;
      return { data: undefined, status: reply.status, statusText: 'OK', headers: {}, config } as AxiosResponse;
    }
    return { data: session(server.rows()), status: 200, statusText: 'OK', headers: {}, config } as AxiosResponse;
  };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<ModalAsistenciaCurso isOpen onClose={() => {}} sectionCourseId={10} courseName="Ciencias" gradeSectionSubtitle="1° A" />); });
    await act(async () => { await new Promise(res => setTimeout(res, 20)); });
    await run(renderer, calls);
  } finally {
    if (renderer) await act(async () => { renderer.unmount(); });
    httpClient.defaults.adapter = original;
  }
}

const mark = (r: ReactTestRenderer, verb: string, name: string) => r.root.findByProps({ 'aria-label': `Marcar ${verb} a ${name}` });
const settle = () => act(async () => { await new Promise(res => setTimeout(res, 30)); });

test('modal: muestra la etiqueta de cada justificación y deshabilita la fila APROBADA con su explicación', async () => {
  const rows: [TeacherAttendanceStatus | null, JustificationStatus | null][] = [['INASISTENCIA', 'APROBADA'], ['TARDANZA', 'PENDIENTE'], ['INASISTENCIA', 'OBSERVADA'], ['INASISTENCIA', 'RECHAZADA']];
  await withModal({ rows: () => rows }, async r => {
    const shown = text(r.root);
    for (const label of ['Justificación aprobada', 'Justificación pendiente', 'Justificación observada', 'Justificación rechazada']) assert.ok(shown.includes(label), label);
    const locked = mark(r, 'Presente', 'Ana Arias');
    assert.equal(locked.props.disabled, true);
    assert.equal(text(r.root.findByProps({ id: locked.props['aria-describedby'] })), 'Solo Dirección puede corregir esta asistencia.');
    for (const name of NAMES.slice(1)) assert.equal(mark(r, 'Presente', name).props.disabled, false, name);
    assert.equal(r.root.findAll(n => n.props.id === 'modal-bloqueo-asistencia-102').length, 0, 'solo la fila aprobada lleva el aviso');
  });
});

test('modal: «Marcar todos presentes» no cambia la fila APROBADA', async () => {
  await withModal({ rows: () => [['INASISTENCIA', 'APROBADA'], ['TARDANZA', null]] }, async (r, calls) => {
    await act(async () => { r.root.findAllByType('button').find(b => text(b).includes('Marcar todos presentes'))!.props.onClick(); });
    assert.equal(mark(r, 'Falta', 'Ana Arias').props['aria-pressed'], true);
    assert.equal(mark(r, 'Presente', 'Beto Ríos').props['aria-pressed'], true);
    assert.ok(calls.length > 0);
  });
});

test('modal: 409 ATTENDANCE_JUSTIFICATION_APPROVED muestra el mensaje del backend y recarga la sesión', async () => {
  let approved = false;
  const rows = (): [TeacherAttendanceStatus | null, JustificationStatus | null][] => [['INASISTENCIA', approved ? 'APROBADA' : 'PENDIENTE'], ['PRESENTE', null]];
  const conflict = new AxiosError('x', 'ERR_BAD_REQUEST', undefined, undefined, { status: 409, data: { error: 'Conflict', message: APPROVED_MESSAGE, code: 'ATTENDANCE_JUSTIFICATION_APPROVED' } } as AxiosResponse);
  await withModal({ rows, put: () => { approved = true; return conflict; } }, async (r, calls) => {
    await act(async () => { mark(r, 'Presente', 'Ana Arias').props.onClick(); });
    await act(async () => { r.root.findByProps({ id: 'attendance-reason-input' }).props.onChange({ target: { value: 'Corrección' } }); });
    const gets = calls.filter(c => c.method === 'GET').length;
    await act(async () => { await r.root.findAllByType('button').find(b => text(b) === 'Guardar asistencia')!.props.onClick(); });
    await settle();
    assert.ok(text(r.root).includes(APPROVED_MESSAGE));
    assert.ok(calls.filter(c => c.method === 'GET').length > gets, 'recargó');
    assert.equal(mark(r, 'Presente', 'Ana Arias').props.disabled, true, 'la fila quedó bloqueada');
    assert.equal(r.root.findByProps({ id: 'attendance-reason-input' }).props.value, 'Corrección', 'el motivo se conserva');
  });
});
