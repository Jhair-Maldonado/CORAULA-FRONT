'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMPTY_ALERT_FILTERS,
  filterError,
  toListParams,
  toSecurityAlertsPageView,
  type SecurityAlertFilters,
  type SecurityAlertsPageView,
} from '@/adapters/securityAlertsAdapter';
import {
  securityAlertErrorMessage,
  securityAlertHttpStatus,
  securityAlertsService,
} from '@/services/management/securityAlertsService';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import type { SecurityAlertReviewStateApi } from '@/types/securityAlertsApi';

export const SECURITY_ALERTS_PAGE_SIZE = 20;

/** Resultado de registrar una revisión: `message` es un texto apto para mostrar y nunca viene del backend. */
export type ReviewOutcome = { ok: true } | { ok: false; message: string };

export interface UseSecurityAlerts {
  /** Filtros que el usuario está editando (aún no aplicados). */
  filters: SecurityAlertFilters;
  setFilters: (next: SecurityAlertFilters) => void;
  /** Error de validación de los filtros, o null. */
  filterMessage: string | null;
  apply: () => void;
  clear: () => void;
  goToPage: (page: number) => void;
  reload: () => void;
  loading: boolean;
  error: string | null;
  /** El backend respondió 403: se muestra el estado de acceso denegado. */
  forbidden: boolean;
  data: SecurityAlertsPageView | null;
  /** Registra la revisión y recarga la lista (también ante un 409, porque otra persona ya la resolvió). */
  review: (id: number, state: SecurityAlertReviewStateApi, reason: string) => Promise<ReviewOutcome>;
}

/**
 * Estado de la pestaña «Alertas de seguridad» de Auditoría: consulta paginada con filtros, cancelación de
 * peticiones obsoletas y revisión con recarga. Sin `canRead` no llama al servicio; sin `canReview` tampoco revisa.
 */
export function useSecurityAlerts(canRead: boolean, canReview: boolean): UseSecurityAlerts {
  const [filters, setFilters] = useState<SecurityAlertFilters>(EMPTY_ALERT_FILTERS);
  const [filterMessage, setFilterMessage] = useState<string | null>(null);
  const [query, setQuery] = useState<{ filters: SecurityAlertFilters; page: number }>({ filters: EMPTY_ALERT_FILTERS, page: 0 });
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: SecurityAlertsPageView; error?: string; status?: number } | null>(null);
  const reviewingRef = useRef(false);

  const key = JSON.stringify([query, revision]);
  const loading = canRead && result?.key !== key;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    securityAlertsService.list(toListParams(query.filters, query.page, SECURITY_ALERTS_PAGE_SIZE), controller.signal)
      .then(page => { if (!controller.signal.aborted) setResult({ key, data: toSecurityAlertsPageView(page) }); })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: securityAlertErrorMessage(error), status: securityAlertHttpStatus(error) });
      });
    return () => controller.abort();
  }, [canRead, query, key]);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const apply = useCallback(() => {
    const message = filterError(filters);
    setFilterMessage(message);
    if (message) return;
    setQuery({ filters, page: 0 });
    setRevision(n => n + 1);
  }, [filters]);

  const clear = useCallback(() => {
    setFilters(EMPTY_ALERT_FILTERS);
    setFilterMessage(null);
    setQuery({ filters: EMPTY_ALERT_FILTERS, page: 0 });
    setRevision(n => n + 1);
  }, []);

  const goToPage = useCallback((page: number) => setQuery(previous => ({ ...previous, page: Math.max(0, page) })), []);

  const review = useCallback(async (id: number, state: SecurityAlertReviewStateApi, reason: string): Promise<ReviewOutcome> => {
    // Guard síncrono: un segundo envío antes de que React deshabilite el botón no genera otra petición.
    if (!canReview) return { ok: false, message: FORBIDDEN_ACTION_MESSAGE };
    if (reviewingRef.current) return { ok: false, message: 'Ya se está guardando la revisión.' };
    reviewingRef.current = true;
    try {
      await securityAlertsService.review(id, { state, reason });
      reload();
      return { ok: true };
    } catch (error) {
      if (securityAlertHttpStatus(error) === 409 || securityAlertHttpStatus(error) === 404) reload();
      return { ok: false, message: securityAlertErrorMessage(error, 'review') };
    } finally {
      reviewingRef.current = false;
    }
  }, [canReview, reload]);

  const current = loading ? undefined : result ?? undefined;
  return {
    filters, setFilters, filterMessage, apply, clear, goToPage, reload,
    loading,
    error: current?.error ?? null,
    forbidden: current?.status === 403,
    data: current?.data ?? null,
    review,
  };
}
