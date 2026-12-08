'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toSupervisedThread, type SupervisedThreadView } from '@/adapters/managementMessagingAdapter';
import {
  SUPERVISION_PAGE_SIZE, managementMessagingErrorMessage, managementMessagingHttpStatus, managementMessagingService,
} from '@/services/management/managementMessagingService';
import type { ConversationMessageResponse, ConversationSummaryResponse } from '@/types/messagingApi';

export interface UseSupervisedConversation {
  /** Hay una lectura en curso (primera página). */
  loading: boolean;
  /** Error de la primera lectura; el formulario del motivo sigue disponible para reintentar. */
  error: string | null;
  forbidden: boolean;
  notFound: boolean;
  /** Conversación leída, o null mientras no haya una lectura registrada. */
  thread: SupervisedThreadView | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Fallo al cargar anteriores; el hilo visible se conserva. */
  notice: string | null;
  /** Abre la lectura con el motivo: registra una auditoría. Sin sondeo ni reintentos automáticos. */
  start: (reason: string) => Promise<void>;
  /** Carga la página siguiente (mensajes anteriores) reenviando el mismo motivo: cada página queda auditada. */
  loadOlder: () => void;
}

interface Snapshot {
  conversation: ConversationSummaryResponse;
  /** Del más reciente al más antiguo. */
  messages: ConversationMessageResponse[];
  page: number;
  totalPages: number;
}

/**
 * Lectura supervisada de una conversación (`POST /v1/management/messaging/conversations/{id}/supervise`).
 * SECURITY: cada página pedida registra una auditoría CONVERSATION_SUPERVISED con el motivo; por eso no hay sondeo, no se pide nada al
 * montar y solo `start` y `loadOlder` (acciones del usuario) llaman al servicio.
 * DECISION(#188, D3 y D4): el motivo vive solo en una referencia en memoria mientras el hook está montado (el modal abierto); no se
 * guarda en almacenamiento ni en el estado de la vista, y se descarta al desmontar.
 */
export function useSupervisedConversation(conversationId: number, highlightMessageId: number | null): UseSupervisedConversation {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reason = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => { controller.current?.abort(); reason.current = null; }, []);

  const start = useCallback(async (value: string): Promise<void> => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    setLoading(true);
    setError(null);
    try {
      const response = await managementMessagingService.supervise(conversationId, value, { page: 0, size: SUPERVISION_PAGE_SIZE }, own.signal);
      if (own.signal.aborted) return;
      reason.current = value.trim();
      setSnapshot({ conversation: response.conversation, messages: response.messages.content, page: 0, totalPages: response.messages.totalPages });
    } catch (failure) {
      if (!own.signal.aborted) setError({ message: managementMessagingErrorMessage(failure, 'supervise'), status: managementMessagingHttpStatus(failure) });
    } finally {
      if (!own.signal.aborted) setLoading(false);
    }
  }, [conversationId]);

  const loadOlder = useCallback(() => {
    const motive = reason.current;
    if (!snapshot || motive === null || loadingOlder || snapshot.page + 1 >= snapshot.totalPages) return;
    const next = snapshot.page + 1;
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    setLoadingOlder(true);
    setNotice(null);
    managementMessagingService.supervise(conversationId, motive, { page: next, size: SUPERVISION_PAGE_SIZE }, own.signal)
      .then(response => {
        if (own.signal.aborted) return;
        setSnapshot(previous => {
          if (!previous) return previous;
          const known = new Set(previous.messages.map(message => message.id));
          const merged = [...previous.messages, ...response.messages.content.filter(message => !known.has(message.id))];
          return { ...previous, messages: merged, page: next, totalPages: response.messages.totalPages };
        });
      })
      .catch(failure => { if (!own.signal.aborted) setNotice(managementMessagingErrorMessage(failure, 'supervise')); })
      .finally(() => { if (!own.signal.aborted) setLoadingOlder(false); });
  }, [conversationId, snapshot, loadingOlder]);

  const thread = useMemo(
    () => (snapshot ? toSupervisedThread(snapshot.conversation, snapshot.messages, highlightMessageId) : null),
    [snapshot, highlightMessageId],
  );

  return {
    loading, error: error?.message ?? null, forbidden: error?.status === 403, notFound: error?.status === 404, thread,
    hasOlder: !!snapshot && snapshot.page + 1 < snapshot.totalPages, loadingOlder, notice, start, loadOlder,
  };
}
