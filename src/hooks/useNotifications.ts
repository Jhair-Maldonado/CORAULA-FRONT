'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toNotificationsPageView, type NotificationItem } from '@/adapters/notificationsAdapter';
import {
  NOTIFICATIONS_PAGE_SIZE, NOTIFICATION_GONE_MESSAGE, isNotificationGone, notificationErrorMessage, notificationHttpStatus, notificationsService,
} from '@/services/notificationsService';

/** Intervalo del sondeo del contador (decisión de FRONT #185). */
export const NOTIFICATIONS_POLL_MS = 60_000;
/** Evento de la ventana: avisa a los contadores montados que una notificación cambió de estado. */
export const NOTIFICATIONS_CHANGED_EVENT = 'notifications:changed';

export type NotificationsFilter = 'all' | 'unread';

export interface UseNotificationsOptions {
  /** Mantiene el contador de no leídas (consulta inicial y sondeo). Por defecto, false. */
  counter?: boolean;
  /** Carga la lista (primera página y «Cargar más»). Por defecto, false. */
  list?: boolean;
}

export interface UseNotifications {
  /** No leídas según el backend; null mientras no se conoce. */
  unread: number | null;
  filter: NotificationsFilter;
  setFilter: (filter: NotificationsFilter) => void;
  items: NotificationItem[];
  /** Primera carga de la lista: todavía no hay nada que mostrar. */
  loading: boolean;
  /** Mensaje apto para mostrar si la carga falló; `reload` reintenta. */
  error: string | null;
  /** El backend respondió 403: se muestra el estado de acceso denegado. */
  forbidden: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  /** Fallo de «Cargar más» o de marcar como leída; no oculta la lista. */
  notice: string | null;
  loadMore: () => void;
  /** Vuelve a pedir la lista y el contador (al abrir el panel o al reintentar). */
  reload: () => void;
  /** Marca como leída de forma optimista y revierte si falla. */
  markRead: (id: string) => Promise<void>;
}

interface Load {
  key: string;
  filter: NotificationsFilter;
  items?: NotificationItem[];
  /** totalElements del backend para el filtro de esta carga. */
  total?: number;
  error?: string;
  status?: number;
}

/** Página y tamaño que empiezan exactamente en `offset` (ver DECISION(#185) en `loadMore`). */
function windowAt(offset: number): { page: number; size: number } {
  if (offset % NOTIFICATIONS_PAGE_SIZE === 0) return { page: offset / NOTIFICATIONS_PAGE_SIZE, size: NOTIFICATIONS_PAGE_SIZE };
  for (let size = Math.min(100, offset); size > 1; size--) if (offset % size === 0) return { page: offset / size, size };
  return { page: offset, size: 1 };
}

const isVisible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * Estado de la bandeja de notificaciones (FRONT #185, RFC-026).
 *
 * - Contador (`counter`): `GET ?unreadOnly=true&size=1` y lectura de `totalElements`. Se consulta al montar, cada 60 s solo con
 *   la pestaña visible, al llamar a `reload` y cuando otra instancia emite {@link NOTIFICATIONS_CHANGED_EVENT}. Ante un 401 o 403
 *   no se vuelve a consultar. Un fallo transitorio conserva el último valor.
 * - Lista (`list`): páginas de 20 con filtro «Todas / No leídas» (`unreadOnly`), «Cargar más» y cancelación de peticiones obsoletas.
 *   Al recargar se conserva lo ya mostrado hasta que llega la respuesta.
 * - `markRead`: el clic solo marca como leída (no navega al recurso). El cambio es optimista; si falla se revierte, y ante un 404
 *   NOTIFICATION_NOT_FOUND la notificación se retira de la lista.
 */
export function useNotifications({ counter = false, list = false }: UseNotificationsOptions = {}): UseNotifications {
  const [unread, setUnread] = useState<number | null>(null);
  const [filter, setFilter] = useState<NotificationsFilter>('all');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Load | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const counterStopped = useRef(false);
  const moreInFlight = useRef(false);
  const pending = useRef(new Set<string>());
  /** Marcadas con éxito desde que empezó la última carga: una respuesta anterior a la marca no las revive como sin leer. */
  const doneRead = useRef(new Set<string>());
  const moreController = useRef<AbortController | null>(null);
  const resultRef = useRef<Load | null>(null);
  useEffect(() => { resultRef.current = result; }, [result]);

  useEffect(() => {
    if (!counter) return;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      if (counterStopped.current) return;
      controller?.abort();
      const own = new AbortController();
      controller = own;
      notificationsService.unreadCount(own.signal)
        .then(count => { if (!own.signal.aborted) setUnread(count); })
        .catch(error => {
          if (own.signal.aborted) return;
          const status = notificationHttpStatus(error);
          if (status === 401 || status === 403) {
            counterStopped.current = true;
            clearInterval(timer);
          }
        });
    };
    tick();
    timer = setInterval(() => { if (isVisible()) tick(); }, NOTIFICATIONS_POLL_MS);
    const target = typeof window === 'undefined' ? null : window;
    target?.addEventListener?.(NOTIFICATIONS_CHANGED_EVENT, tick);
    return () => {
      clearInterval(timer);
      controller?.abort();
      target?.removeEventListener?.(NOTIFICATIONS_CHANGED_EVENT, tick);
    };
  }, [counter, revision]);

  /** Conserva como leídas las que se están marcando o ya se marcaron: la respuesta del servidor puede ser anterior a la marca. */
  const keepMarks = useCallback((items: NotificationItem[]) => (
    items.map(item => (!item.read && (pending.current.has(item.id) || doneRead.current.has(item.id)) ? { ...item, read: true } : item))
  ), []);

  const key = JSON.stringify([filter, revision]);
  useEffect(() => {
    if (!list) return;
    // Una carga nueva reemplaza a cualquier «Cargar más» en curso y libera el botón.
    moreController.current?.abort();
    moreController.current = null;
    moreInFlight.current = false;
    setLoadingMore(false);
    doneRead.current.clear();
    const controller = new AbortController();
    notificationsService.list({ page: 0, size: NOTIFICATIONS_PAGE_SIZE, unreadOnly: filter === 'unread' }, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        const view = toNotificationsPageView(page);
        setResult({ key, filter, items: keepMarks(view.items), total: view.totalElements });
        setNotice(null);
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, filter, error: notificationErrorMessage(error), status: notificationHttpStatus(error) });
      });
    return () => controller.abort();
  }, [list, filter, key, keepMarks]);

  useEffect(() => () => moreController.current?.abort(), []);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const announceChange = useCallback(() => {
    if (typeof window !== 'undefined') window.dispatchEvent?.(new Event(NOTIFICATIONS_CHANGED_EVENT));
  }, []);

  /**
   * DECISION(#185): con «No leídas» el servidor achica el conjunto cuando se marca una notificación, así que pedir la «página
   * siguiente» saltaría las que quedaron desplazadas. «Cargar más» pide entonces a partir de la cantidad de no leídas que ya se
   * muestran (el desplazamiento real en el servidor), eligiendo un tamaño que lo divida (20 si es múltiplo de 20, si no el mayor
   * divisor hasta 100) para poder expresarlo como página y tamaño. Con «Todas» el desplazamiento es la cantidad mostrada.
   */
  const loadMore = useCallback(() => {
    const current = resultRef.current;
    if (!list || moreInFlight.current || !current?.items || current.total === undefined) return;
    const offset = current.filter === 'unread' ? current.items.filter(item => !item.read).length : current.items.length;
    if (offset >= current.total) return;
    const { page, size } = windowAt(offset);
    moreInFlight.current = true;
    setLoadingMore(true);
    setNotice(null);
    const base = current.key;
    const own = new AbortController();
    moreController.current = own;
    notificationsService.list({ page, size, unreadOnly: current.filter === 'unread' }, own.signal)
      .then(response => {
        if (own.signal.aborted) return;
        const view = toNotificationsPageView(response);
        setResult(previous => {
          if (!previous || previous.key !== base || !previous.items) return previous;
          const known = new Set(previous.items.map(item => item.id));
          return { ...previous, items: [...previous.items, ...keepMarks(view.items).filter(item => !known.has(item.id))], total: view.totalElements };
        });
      })
      .catch(error => { if (!own.signal.aborted) setNotice(notificationErrorMessage(error)); })
      .finally(() => {
        if (moreController.current !== own) return;
        moreController.current = null;
        moreInFlight.current = false;
        setLoadingMore(false);
      });
  }, [list, keepMarks]);

  const patchItems = useCallback((change: (items: NotificationItem[]) => NotificationItem[]) => {
    setResult(previous => (previous?.items ? { ...previous, items: change(previous.items) } : previous));
  }, []);

  const markRead = useCallback(async (id: string) => {
    const item = resultRef.current?.items?.find(candidate => candidate.id === id);
    if (!item || item.read || pending.current.has(id)) return;
    pending.current.add(id);
    setNotice(null);
    patchItems(items => items.map(candidate => (candidate.id === id ? { ...candidate, read: true } : candidate)));
    setUnread(count => (count === null ? count : Math.max(0, count - 1)));
    try {
      await notificationsService.markRead(id);
      doneRead.current.add(id);
      announceChange();
    } catch (error) {
      if (isNotificationGone(error)) {
        patchItems(items => items.filter(candidate => candidate.id !== id));
        setNotice(NOTIFICATION_GONE_MESSAGE);
        announceChange();
      } else {
        patchItems(items => items.map(candidate => (candidate.id === id ? { ...candidate, read: false } : candidate)));
        setUnread(count => (count === null ? count : count + 1));
        setNotice(notificationErrorMessage(error, 'markRead'));
      }
    } finally {
      pending.current.delete(id);
    }
  }, [patchItems, announceChange]);

  // Lo ya cargado del filtro actual se conserva mientras llega la recarga; el error y el 403 son solo de la consulta vigente.
  const data = result?.items && result.filter === filter ? result : null;
  const exact = result?.key === key ? result : null;
  return {
    unread, filter, setFilter,
    items: data?.items ?? [],
    loading: list && !data && !exact,
    error: exact?.error ?? null,
    forbidden: exact?.status === 403,
    hasMore: !!data && data.total !== undefined && (filter === 'unread' ? data.items!.filter(item => !item.read).length : data.items!.length) < data.total,
    loadingMore, notice, loadMore, reload, markRead,
  };
}
