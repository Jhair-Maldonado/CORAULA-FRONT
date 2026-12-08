'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toThreadHeader, toThreadMessages, type MessageView, type ThreadHeader } from '@/adapters/messagingAdapter';
import { isTabVisible, MESSAGING_POLL_MS } from '@/hooks/useConversations';
import { MESSAGING_PAGE_SIZE, isBlockedByFilter, isOutsideHours, messagingErrorMessage, messagingHttpStatus, messagingService } from '@/services/messagingService';
import type { ConversationMessageResponse, ConversationSummaryResponse, MessagingRoleApi } from '@/types/messagingApi';

export interface UseConversationThread {
  loading: boolean;
  error: string | null;
  /** 403 del backend: sin acceso a la conversación. */
  forbidden: boolean;
  /** 404 del backend: la conversación ya no existe. */
  notFound: boolean;
  header: ThreadHeader | null;
  /** Orden ascendente (el más antiguo primero). */
  messages: MessageView[];
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Fallo al cargar anteriores o al actualizar; el hilo visible se conserva. */
  notice: string | null;
  sending: boolean;
  /** Mensaje de error del último envío (se limpia al reintentar). */
  sendError: string | null;
  /** Texto que el backend rechazó por el filtro de palabras: la vista conserva el contenido del campo. */
  blocked: boolean;
  /** Se pidió un envío y el backend respondió 409 de horario. */
  outsideHours: boolean;
  /** Envía el texto; true si el backend lo guardó. Sin actualización optimista: el mensaje aparece al confirmarse. */
  send: (content: string) => Promise<boolean>;
  /** Reporta un mensaje; devuelve null si quedó registrado o el mensaje de error. */
  report: (messageId: number, reason: string) => Promise<string | null>;
  loadOlder: () => void;
  reload: () => void;
  refresh: () => void;
}

interface Snapshot {
  key: string;
  detail?: ConversationSummaryResponse;
  /** Del más reciente al más antiguo, como los entrega el backend. */
  messages: ConversationMessageResponse[];
  page: number;
  totalPages: number;
  error?: string;
  status?: number;
}

/** Une por id: la primera lista manda (versión más reciente del servidor) y se conservan las demás. */
function mergeById(fresh: readonly ConversationMessageResponse[], rest: readonly ConversationMessageResponse[]): ConversationMessageResponse[] {
  const ids = new Set(fresh.map(m => m.id));
  return [...fresh, ...rest.filter(m => !ids.has(m.id))].sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || b.id - a.id);
}

/**
 * Hilo de una conversación: detalle (`GET /v1/me/conversations/{id}`) y mensajes (`.../messages`), con «Cargar anteriores»,
 * envío, reporte y sondeo cada `pollMs` solo con la pestaña visible (D4). Con `conversationId` nulo o sin `enabled` no llama
 * a ningún servicio. Cambiar de conversación o desmontar cancela las peticiones y limpia el intervalo.
 */
export function useConversationThread(conversationId: number | null, enabled: boolean, role: MessagingRoleApi | null, pollMs: number = MESSAGING_POLL_MS): UseConversationThread {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [outsideHours, setOutsideHours] = useState(false);
  // Ids que el usuario de la sesión reportó aquí (tras el 201); se descartan al cambiar de conversación. Ver SECURITY en el adapter.
  const [reportedMine, setReportedMine] = useState<{ conversationId: number | null; ids: ReadonlySet<number> }>({ conversationId: null, ids: new Set() });
  const active = enabled && conversationId !== null;
  const id = conversationId as number;
  const key = `${conversationId}|${revision}`;
  const loading = active && snapshot?.key !== key;
  const live = useRef<AbortController | null>(null);
  const older = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    Promise.all([
      messagingService.detail(id, controller.signal),
      messagingService.messages(id, { page: 0, size: MESSAGING_PAGE_SIZE }, controller.signal),
    ])
      .then(([detail, page]) => {
        if (!controller.signal.aborted) setSnapshot({ key, detail, messages: page.content, page: 0, totalPages: page.totalPages });
      })
      .catch(error => {
        if (!controller.signal.aborted) setSnapshot({ key, messages: [], page: 0, totalPages: 0, error: messagingErrorMessage(error, 'messages'), status: messagingHttpStatus(error) });
      });
    return () => controller.abort();
  }, [active, id, key]);

  const refresh = useCallback(() => {
    if (!active) return;
    live.current?.abort();
    const controller = new AbortController();
    live.current = controller;
    messagingService.messages(id, { page: 0, size: MESSAGING_PAGE_SIZE }, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        setNotice(null);
        setSnapshot(previous => (previous && previous.key === key ? { ...previous, messages: mergeById(page.content, previous.messages), totalPages: Math.max(previous.totalPages, page.totalPages) } : previous));
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(messagingErrorMessage(error, 'messages')); });
  }, [active, id, key]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => { if (isTabVisible()) refresh(); }, pollMs);
    return () => { clearInterval(timer); live.current?.abort(); older.current?.abort(); };
  }, [active, pollMs, refresh]);

  const loadOlder = useCallback(() => {
    if (!active || !snapshot || snapshot.key !== key || loadingOlder || snapshot.page + 1 >= snapshot.totalPages) return;
    const next = snapshot.page + 1;
    const controller = new AbortController();
    older.current = controller;
    setLoadingOlder(true);
    messagingService.messages(id, { page: next, size: MESSAGING_PAGE_SIZE }, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        setNotice(null);
        setSnapshot(previous => (previous && previous.key === key ? { ...previous, messages: mergeById(previous.messages, page.content), page: next, totalPages: page.totalPages } : previous));
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(messagingErrorMessage(error, 'messages')); })
      .finally(() => setLoadingOlder(false));
  }, [active, id, key, snapshot, loadingOlder]);

  const send = useCallback(async (content: string): Promise<boolean> => {
    if (!active || sending) return false;
    setSending(true);
    setSendError(null);
    setBlocked(false);
    setOutsideHours(false);
    try {
      const message = await messagingService.send(id, content);
      setSnapshot(previous => (previous && previous.key === key
        ? { ...previous, messages: mergeById([message], previous.messages), detail: previous.detail ? { ...previous.detail, lastMessageAt: message.sentAt } : previous.detail }
        : previous));
      return true;
    } catch (error) {
      setSendError(messagingErrorMessage(error, 'send'));
      setBlocked(isBlockedByFilter(error));
      setOutsideHours(isOutsideHours(error));
      return false;
    } finally {
      setSending(false);
    }
  }, [active, id, key, sending]);

  const report = useCallback(async (messageId: number, reason: string): Promise<string | null> => {
    if (!active) return messagingErrorMessage(null, 'report');
    try {
      await messagingService.report(id, messageId, reason);
      setReportedMine(previous => ({ conversationId, ids: new Set([...(previous.conversationId === conversationId ? previous.ids : []), messageId]) }));
      return null;
    } catch (error) {
      return messagingErrorMessage(error, 'report');
    }
  }, [active, id, conversationId]);

  const reload = useCallback(() => setRevision(n => n + 1), []);
  const current = loading ? undefined : snapshot ?? undefined;
  const rawMessages = current?.messages;
  const detail = current?.detail;
  const reportedIds = reportedMine.conversationId === conversationId ? reportedMine.ids : undefined;
  const messages = useMemo(() => toThreadMessages(rawMessages ?? [], role, reportedIds), [rawMessages, role, reportedIds]);
  const header = useMemo(() => (detail ? toThreadHeader(detail) : null), [detail]);

  return {
    loading, error: current?.error ?? null, forbidden: current?.status === 403, notFound: current?.status === 404,
    header, messages,
    hasOlder: !!current && !current.error && current.page + 1 < current.totalPages,
    loadingOlder, notice, sending, sendError, blocked, outsideHours,
    send, report, loadOlder, reload, refresh,
  };
}
