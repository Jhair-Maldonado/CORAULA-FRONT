import test from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import httpClient from '../src/services/httpClient';
import {
  NOTIFICATION_GONE_MESSAGE, NotificationValidationError, isNotificationGone, notificationErrorMessage, notificationsService,
} from '../src/services/notificationsService';
import { createMockAdapter, findMockRoute } from '../src/mocks/http/mockAdapter';
import { withUsagePolicyAccepted } from './helpers/mockStore';
import { createMockStore } from '../src/mocks/http/fixtures/shared';
import { mockNotificationId } from '../src/mocks/http/fixtures/notifications';
import { createMockToken, MOCK_USERS } from '../src/mocks/http/mockAuth';
import type { BackendRole } from '../src/types';
import type { PagedNotificationsResponse } from '../src/types/notificationsApi';

// FRONT #185 (RFC-026): servicio de la bandeja y sus rutas simuladas. Datos ficticios; ninguna prueba sale a la red.
const reply = (config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse => ({ status, data, config, statusText: 'OK', headers: new AxiosHeaders() });
const failure = (status: number, data: unknown = { error: 'X', message: 'DETALLE PRIVADO' }): AxiosError => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  return new AxiosError('DETALLE PRIVADO', 'ERR_TEST', config, undefined, { status, data, config, statusText: 'Rejected', headers: {} } as AxiosResponse);
};
const page = (over: Partial<PagedNotificationsResponse> = {}): PagedNotificationsResponse => ({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, ...over });

async function withAdapter(
  handler: (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>,
  run: (calls: InternalAxiosRequestConfig[]) => Promise<void>,
) {
  const original = httpClient.defaults.adapter;
  const calls: InternalAxiosRequestConfig[] = [];
  httpClient.defaults.adapter = async config => { calls.push(config); return handler(config); };
  try { await run(calls); } finally { httpClient.defaults.adapter = original; }
}

// ---------- Servicio ----------

test('service: list envía page, size y unreadOnly, y por defecto 0, 20 y false', async () => {
  await withAdapter(config => reply(config, page()), async calls => {
    await notificationsService.list();
    await notificationsService.list({ page: 2, size: 50, unreadOnly: true });
    assert.equal(calls[0].method, 'get');
    assert.equal(calls[0].url, '/v1/me/notifications');
    assert.deepEqual(calls[0].params, { page: 0, size: 20, unreadOnly: false });
    assert.deepEqual(calls[1].params, { page: 2, size: 50, unreadOnly: true });
  });
});

test('service: list valida sin red la paginación del contrato', async () => {
  await withAdapter(config => reply(config, page()), async calls => {
    for (const params of [{ page: -1 }, { page: 1_000_001 }, { page: 1.5 }, { size: 0 }, { size: 101 }, { size: Number.NaN }]) {
      await assert.rejects(notificationsService.list(params), NotificationValidationError);
    }
    await notificationsService.list({ page: 1_000_000, size: 100 });
    assert.equal(calls.length, 1, 'solo la petición válida salió');
  });
});

test('service: el contador sale de totalElements con unreadOnly=true y size=1', async () => {
  await withAdapter(config => reply(config, page({ size: 1, totalElements: 12, totalPages: 12 })), async calls => {
    assert.equal(await notificationsService.unreadCount(), 12);
    assert.deepEqual(calls[0].params, { page: 0, size: 1, unreadOnly: true });
  });
  await withAdapter(config => reply(config, { content: [] }), async () => {
    assert.equal(await notificationsService.unreadCount(), 0, 'sin totalElements no inventa un número');
  });
});

test('service: markRead envía PATCH al id y rechaza sin red lo que no es un UUID', async () => {
  const id = mockNotificationId(1, 1);
  await withAdapter(config => reply(config, undefined, 204), async calls => {
    await notificationsService.markRead(id);
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, `/v1/me/notifications/${id}/read`);
    for (const bad of ['', '1', '../auth/logout', `${id}/x`, 'x'.repeat(36)]) {
      await assert.rejects(notificationsService.markRead(bad), NotificationValidationError);
    }
    assert.equal(calls.length, 1);
  });
});

test('service: 404 NOTIFICATION_NOT_FOUND se reconoce y se traduce; un 404 sin code o con otro estado no', () => {
  const gone = failure(404, { code: 'NOTIFICATION_NOT_FOUND', message: 'DETALLE PRIVADO' });
  assert.equal(isNotificationGone(gone), true);
  assert.equal(notificationErrorMessage(gone, 'markRead'), 'La notificación ya no está disponible.');
  assert.equal(NOTIFICATION_GONE_MESSAGE, 'La notificación ya no está disponible.');
  assert.equal(isNotificationGone(failure(404)), false);
  assert.equal(isNotificationGone(failure(400, { code: 'NOTIFICATION_NOT_FOUND' })), false);
});

test('service: mensajes por estado, 400 NOTIFICATION_INVALID_REQUEST incluido, sin repetir el texto del servidor', () => {
  assert.equal(notificationErrorMessage(failure(400, { code: 'NOTIFICATION_INVALID_REQUEST', message: 'DETALLE PRIVADO' })), 'La consulta de notificaciones no es válida.');
  assert.equal(notificationErrorMessage(failure(401)), 'Tu sesión expiró. Vuelve a iniciar sesión.');
  assert.equal(notificationErrorMessage(failure(403)), 'No tienes permiso para ver tus notificaciones.');
  assert.equal(notificationErrorMessage(failure(500)), 'No se pudieron cargar las notificaciones. Intenta nuevamente.');
  assert.equal(notificationErrorMessage(failure(500), 'markRead'), 'No se pudo marcar la notificación como leída. Intenta nuevamente.');
  assert.equal(notificationErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK')), 'No se pudo conectar con el servidor. Intenta nuevamente.');
  assert.equal(notificationErrorMessage(new NotificationValidationError('Mensaje local.')), 'Mensaje local.');
  for (const status of [400, 401, 403, 404, 500]) assert.ok(!notificationErrorMessage(failure(status)).includes('PRIVADO'));
});

// ---------- Rutas simuladas (MOCK) ----------

const EMAIL = Object.fromEntries(Object.entries(MOCK_USERS).map(([email, role]) => [role, email])) as Record<BackendRole, string>;

function mockAs(role: BackendRole | null, store = withUsagePolicyAccepted(createMockStore())) {
  const mock = createMockAdapter({ latencyMs: 0, store });
  const token = role ? createMockToken(EMAIL[role], role) : null;
  return (config: InternalAxiosRequestConfig) => mock(token ? { ...config, headers: AxiosHeaders.from(config.headers).set('Authorization', `Bearer ${token}`) } : config);
}

test('mock: las rutas GET y PATCH están registradas', () => {
  assert.ok(findMockRoute('GET', '/v1/me/notifications'));
  assert.ok(findMockRoute('PATCH', `/v1/me/notifications/${mockNotificationId(1, 1)}/read`));
});

test('mock: cada rol obtiene su bandeja, de la más reciente a la más antigua', async () => {
  const expected: Record<BackendRole, { total: number; unread: number; types: string[] }> = {
    APODERADO: { total: 4, unread: 3, types: ['ATTENDANCE_RECORDED', 'INCIDENT_REGISTERED', 'JUSTIFICATION_DECIDED', 'BIMESTER_REPORT_PUBLISHED'] },
    ESTUDIANTE: { total: 3, unread: 2, types: ['ACTIVITY_PUBLISHED', 'MATERIAL_PUBLISHED', 'BIMESTER_REPORT_PUBLISHED'] },
    DOCENTE: { total: 2, unread: 1, types: ['GRADE_DEADLINE_APPROACHING', 'JUSTIFICATION_DECIDED'] },
    ADMINISTRADOR: { total: 1, unread: 1, types: ['SECURITY_ALERT'] },
    DIRECTIVO: { total: 1, unread: 0, types: ['JUSTIFICATION_DECIDED'] },
  };
  for (const role of Object.keys(expected) as BackendRole[]) {
    await withAdapter(mockAs(role), async () => {
      const all = await notificationsService.list();
      assert.deepEqual(all.content.map(n => n.type), expected[role].types, role);
      assert.equal(all.totalElements, expected[role].total, role);
      assert.equal(await notificationsService.unreadCount(), expected[role].unread, role);
      const times = all.content.map(n => Date.parse(n.createdAt));
      assert.deepEqual([...times].sort((a, b) => b - a), times, `${role} ordenada por fecha descendente`);
    });
  }
});

test('mock: unreadOnly y la paginación operan sobre el store', async () => {
  await withAdapter(mockAs('APODERADO'), async () => {
    const unread = await notificationsService.list({ unreadOnly: true });
    assert.equal(unread.content.length, 3);
    assert.ok(unread.content.every(n => n.readAt === null));
    const second = await notificationsService.list({ page: 1, size: 3 });
    assert.deepEqual([second.content.length, second.totalElements, second.totalPages], [1, 4, 2]);
  });
});

test('mock: parámetros inválidos responden 400 NOTIFICATION_INVALID_REQUEST', async () => {
  await withAdapter(mockAs('DOCENTE'), async () => {
    for (const params of [{ size: 101 }, { size: 0 }, { page: -1 }, { page: 1_000_001 }, { unreadOnly: 'quizá' }]) {
      await assert.rejects(httpClient.get('/v1/me/notifications', { params }), (error: unknown) =>
        (error as AxiosError<{ code: string }>).response?.status === 400 && (error as AxiosError<{ code: string }>).response?.data.code === 'NOTIFICATION_INVALID_REQUEST');
    }
  });
});

test('mock: marcar como leída fija readAt, es idempotente y baja el contador solo de ese rol', async () => {
  const store = withUsagePolicyAccepted(createMockStore());
  await withAdapter(mockAs('APODERADO', store), async () => {
    const id = mockNotificationId(1, 1);
    await notificationsService.markRead(id);
    const first = store.notifications.APODERADO.find(n => n.id === id)!.readAt;
    assert.notEqual(first, null);
    await notificationsService.markRead(id);
    assert.equal(store.notifications.APODERADO.find(n => n.id === id)!.readAt, first, 'conserva la primera fecha');
    assert.equal(await notificationsService.unreadCount(), 2);
    assert.equal(store.notifications.ESTUDIANTE.filter(n => n.readAt === null).length, 2, 'la bandeja de otro rol no cambia');
  });
});

test('mock: un id inexistente o de otro rol devuelve 404 NOTIFICATION_NOT_FOUND', async () => {
  await withAdapter(mockAs('APODERADO'), async () => {
    for (const id of [mockNotificationId(9, 9), mockNotificationId(2, 1)]) {
      await assert.rejects(notificationsService.markRead(id), (error: unknown) => isNotificationGone(error), id);
    }
    await assert.rejects(httpClient.patch('/v1/me/notifications/no-es-uuid/read'), /400/);
  });
});

test('mock: sin sesión 401 y sin code', async () => {
  await withAdapter(mockAs(null), async () => {
    await assert.rejects(notificationsService.list(), (error: unknown) => {
      const response = (error as AxiosError<{ code?: string }>).response;
      return response?.status === 401 && response.data.code === undefined;
    });
  });
});
