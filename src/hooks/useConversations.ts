'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toConversationRows, type ConversationRow } from '@/adapters/messagingAdapter';
import { MESSAGING_PAGE_SIZE, messagingErrorMessage, messagingHttpStatus, messagingService } from '@/services/messagingService';
import type { ConversationSummaryResponse, MessagingRoleApi } from '@/types/messagingApi';

/** Sondeo de la lista y del hilo (D4 de FRONT #187): cada 30 s y solo con la pestaña visible. */
export const MESSAGING_POLL_MS = 30_000;

/** Verdadero salvo que la pestaña esté oculta (sin `document`, p. ej. en pruebas, cuenta como visible). */
export function isTabVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

export interface UseConversations {
  loading: boolean;
  error: string | null;
  /** El backend respondió 403: se muestra el estado de acceso denegado. */
  forbidden: boolean;
  rows: ConversationRow[];
  hasMore: boolean;
  loadingMore: boolean;
  /** Mensaje de un fallo al cargar más o al actualizar (la lista visible se conserva). */
  notice: string | null;
  loadMore: () => void;
  /** Reintento tras un error: vuelve al estado de carga. */
  reload: () => void;
  /** Actualiza en silencio (botón «Actualizar» y sondeo). */
  refresh: () => void;
  /** Incorpora una conversación recién creada al inicio de la lista. */
  addConversation: (conversation: ConversationSummaryResponse) => void;
}

interface Snapshot { key: string; items?: ConversationSummaryResponse[]; page: number; totalPages: number; error?: string; status?: number }

const merge = (first: readonly ConversationSummaryResponse[], rest: readonly ConversationSummaryResponse[]) => {
  const ids = new Set(first.map(c => c.id));
  return [...first, ...rest.filter(c => !ids.has(c.id))];
};

/**
 * Lista paginada de conversaciones del usuario (`GET /v1/me/conversations`). Sin `enabled` no llama a ningún servicio.
 * Sondea la primera página cada `pollMs` solo con la pestaña visible y conserva lo ya cargado; cancela las peticiones al
 * desmontar o recargar y limpia el intervalo.
 */
export function useConversations(enabled: boolean, role: MessagingRoleApi | null, pollMs: number = MESSAGING_POLL_MS): UseConversations {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const key = String(revision);
  const loading = enabled && snapshot?.key !== key;
  const live = useRef<AbortController | null>(null);
  const more = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    messagingService.list({ page: 0, size: MESSAGING_PAGE_SIZE }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setSnapshot({ key, items: result.content, page: 0, totalPages: result.totalPages }); })
      .catch(error => {
        if (!controller.signal.aborted) setSnapshot({ key, page: 0, totalPages: 0, error: messagingErrorMessage(error, 'list'), status: messagingHttpStatus(error) });
      });
    return () => controller.abort();
  }, [enabled, key]);

  const refresh = useCallback(() => {
    if (!enabled) return;
    live.current?.abort();
    const controller = new AbortController();
    live.current = controller;
    messagingService.list({ page: 0, size: MESSAGING_PAGE_SIZE }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setNotice(null);
        setSnapshot(previous => (previous?.items
          ? { ...previous, items: merge(result.content, previous.items), totalPages: Math.max(previous.totalPages, result.totalPages) }
          : previous));
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(messagingErrorMessage(error, 'list')); });
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => { if (isTabVisible()) refresh(); }, pollMs);
    return () => { clearInterval(timer); live.current?.abort(); more.current?.abort(); };
  }, [enabled, pollMs, refresh]);

  const loadMore = useCallback(() => {
    if (!snapshot?.items || loadingMore || snapshot.page + 1 >= snapshot.totalPages) return;
    const next = snapshot.page + 1;
    const controller = new AbortController();
    more.current = controller;
    setLoadingMore(true);
    messagingService.list({ page: next, size: MESSAGING_PAGE_SIZE }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setNotice(null);
        setSnapshot(previous => (previous?.items ? { ...previous, items: merge(previous.items, result.content), page: next, totalPages: result.totalPages } : previous));
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(messagingErrorMessage(error, 'list')); })
      .finally(() => setLoadingMore(false));
  }, [snapshot, loadingMore]);

  const reload = useCallback(() => setRevision(n => n + 1), []);
  const addConversation = useCallback((conversation: ConversationSummaryResponse) => {
    setSnapshot(previous => (previous?.items ? { ...previous, items: merge([conversation], previous.items) } : previous));
  }, []);

  const current = loading ? undefined : snapshot ?? undefined;
  const rows = useMemo(() => toConversationRows(current?.items ?? [], role), [current?.items, role]);
  return {
    loading,
    error: current?.error ?? null,
    forbidden: current?.status === 403,
    rows,
    hasMore: !!current?.items && current.page + 1 < current.totalPages,
    loadingMore,
    notice,
    loadMore, reload, refresh, addConversation,
  };
}
