'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isBlockedByFilter, isOutsideHours, messagingErrorMessage, messagingService,
} from '@/services/messagingService';
import type { ConversationSummaryResponse } from '@/types/messagingApi';

/** Valores del formulario «Nueva conversación» tal como los edita la vista (textos y casillas). */
export interface NewConversationValues {
  /** Alumno elegido (id como texto del `<select>`). */
  studentId: string;
  /** Docente elegido; vacío cuando inicia el docente. */
  teacherId: string;
  subject: string;
  includeStudent: boolean;
  initialMessage: string;
}

export interface UseCreateConversation {
  submitting: boolean;
  /** Mensaje del último intento fallido. */
  error: string | null;
  /** El filtro bloqueó el mensaje inicial: la vista conserva el texto. */
  blocked: boolean;
  outsideHours: boolean;
  /** Crea la conversación (`POST /v1/me/conversations`); devuelve la creada o null si falló (ver `error`). */
  create: (values: NewConversationValues) => Promise<ConversationSummaryResponse | null>;
  clearError: () => void;
}

/** Alta de una conversación con mensaje inicial obligatorio (D5). Cancela la petición en curso al desmontar. */
export function useCreateConversation(): UseCreateConversation {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [outsideHours, setOutsideHours] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const create = useCallback(async (values: NewConversationValues) => {
    controller.current?.abort();
    const signal = (controller.current = new AbortController()).signal;
    setSubmitting(true);
    setError(null);
    setBlocked(false);
    setOutsideHours(false);
    try {
      const created = await messagingService.create({
        studentId: Number(values.studentId),
        ...(values.teacherId ? { teacherId: Number(values.teacherId) } : {}),
        subject: values.subject,
        includeStudent: values.includeStudent,
        initialMessage: values.initialMessage,
      }, signal);
      return created;
    } catch (failure) {
      if (!signal.aborted) {
        setError(messagingErrorMessage(failure, 'create'));
        setBlocked(isBlockedByFilter(failure));
        setOutsideHours(isOutsideHours(failure));
      }
      return null;
    } finally {
      if (!signal.aborted) setSubmitting(false);
    }
  }, []);

  const clearError = useCallback(() => { setError(null); setBlocked(false); setOutsideHours(false); }, []);
  return { submitting, error, blocked, outsideHours, create, clearError };
}
