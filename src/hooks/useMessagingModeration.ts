'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  statusOfFilter, toAlertsPage, toReportsPage, toTermRows,
  type AlertRow, type ModerationFilter, type ReportRow, type ResolveAction, type RowsPage, type TermRow,
} from '@/adapters/managementMessagingAdapter';
import {
  MODERATION_PAGE_SIZE, managementMessagingErrorMessage, managementMessagingHttpStatus, managementMessagingService,
  type ManagementMessagingAction,
} from '@/services/management/managementMessagingService';
import type { ForbiddenTermResponse, MessageReportResponse, MessagingAlertResponse, ModerationStatusApi, PagedMessagingResponse } from '@/types/messagingApi';

interface InboxResult<T> { key: string; page?: PagedMessagingResponse<T>; error?: string; status?: number }

export interface UseModerationInbox<Row> {
  /** Filtro de estado; «Abiertos» al abrir (D5). */
  filter: ModerationFilter;
  setFilter: (next: ModerationFilter) => void;
  goToPage: (page: number) => void;
  reload: () => void;
  loading: boolean;
  error: string | null;
  /** El backend respondió 403: se muestra el estado de acceso denegado. */
  forbidden: boolean;
  data: RowsPage<Row> | null;
  /** Resuelve la fila con un motivo; devuelve null si quedó resuelta (y recarga la lista) o el mensaje de error. */
  resolve: (action: ResolveAction, reason: string) => Promise<string | null>;
}

/**
 * Bandeja paginada con filtro de estado, cancelación de peticiones obsoletas y resolución con motivo. Sin `canRead` no llama a ningún
 * servicio. `fetchPage` y `resolve` reciben el servicio concreto (reportes o alertas).
 */
function useModerationInbox<T, Row>(
  canRead: boolean,
  action: ManagementMessagingAction,
  fetchPage: (status: ModerationStatusApi | undefined, page: number, signal: AbortSignal) => Promise<PagedMessagingResponse<T>>,
  toPage: (page: PagedMessagingResponse<T>) => RowsPage<Row>,
  resolveOne: (action: ResolveAction, reason: string) => Promise<unknown>,
): UseModerationInbox<Row> {
  const [filter, setFilterState] = useState<ModerationFilter>('OPEN');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<InboxResult<T> | null>(null);
  const key = `${filter}|${page}|${revision}`;
  const loading = canRead && result?.key !== key;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    fetchPage(statusOfFilter(filter), page, controller.signal)
      .then(loaded => {
        if (controller.signal.aborted) return;
        // Tras resolver la última fila de una página posterior, la recarga puede llegar vacía: se retrocede a la última página existente.
        if (loaded.content.length === 0 && page > 0 && page >= loaded.totalPages) { setPage(Math.max(loaded.totalPages - 1, 0)); return; }
        setResult({ key, page: loaded });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: managementMessagingErrorMessage(error, action), status: managementMessagingHttpStatus(error) });
      });
    return () => controller.abort();
    // `fetchPage` es estable por construcción (solo depende del servicio); la clave resume filtro, página y recarga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, key]);

  const setFilter = useCallback((next: ModerationFilter) => { setFilterState(next); setPage(0); }, []);
  const goToPage = useCallback((next: number) => setPage(Math.max(0, next)), []);
  const reload = useCallback(() => setRevision(n => n + 1), []);

  const resolve = useCallback(async (target: ResolveAction, reason: string): Promise<string | null> => {
    try {
      await resolveOne(target, reason);
      setRevision(n => n + 1);
      return null;
    } catch (error) {
      return managementMessagingErrorMessage(error, target.kind === 'report' ? 'resolveReport' : 'resolveAlert');
    }
  }, [resolveOne]);

  const current = loading ? undefined : result ?? undefined;
  const data = current?.page ? toPage(current.page) : null;

  return { filter, setFilter, goToPage, reload, loading, error: current?.error ?? null, forbidden: current?.status === 403, data, resolve };
}

const fetchReports = (status: ModerationStatusApi | undefined, page: number, signal: AbortSignal) =>
  managementMessagingService.listReports({ status, page, size: MODERATION_PAGE_SIZE }, signal);
const fetchAlerts = (status: ModerationStatusApi | undefined, page: number, signal: AbortSignal) =>
  managementMessagingService.listAlerts({ status, page, size: MODERATION_PAGE_SIZE }, signal);
// Los reportes solo se resuelven como reporte; en alertas, «reporte» (D2) o «alerta» según el tipo.
const resolveReportOnly = (target: ResolveAction, reason: string) => managementMessagingService.resolveReport(target.targetId, reason);
const resolveFromAlerts = (target: ResolveAction, reason: string) =>
  target.kind === 'report' ? managementMessagingService.resolveReport(target.targetId, reason) : managementMessagingService.resolveAlert(target.targetId, reason);

/**
 * Bandeja de reportes de mensajes (`GET /v1/management/messaging/reports`; resolver: `POST .../reports/{id}/resolve`).
 * Sin `canRead` no hace ninguna petición.
 */
export function useMessagingReports(canRead: boolean): UseModerationInbox<ReportRow> {
  return useModerationInbox<MessageReportResponse, ReportRow>(canRead, 'listReports', fetchReports, toReportsPage, resolveReportOnly);
}

/**
 * Bandeja de alertas (`GET /v1/management/messaging/alerts`). Resolver una alerta de mensaje reportado resuelve el reporte
 * (`POST .../reports/{id}/resolve`, que cierra también la alerta); una de término bloqueado, la alerta (`POST .../alerts/{id}/resolve`).
 * Sin `canRead` no hace ninguna petición.
 */
export function useMessagingAlerts(canRead: boolean): UseModerationInbox<AlertRow> {
  return useModerationInbox<MessagingAlertResponse, AlertRow>(canRead, 'listAlerts', fetchAlerts, toAlertsPage, resolveFromAlerts);
}

export interface UseForbiddenTerms {
  loading: boolean;
  error: string | null;
  forbidden: boolean;
  terms: TermRow[] | null;
  reload: () => void;
  /** Agrega un término; devuelve null si quedó guardado (y recarga la lista) o el mensaje de error. */
  add: (term: string) => Promise<string | null>;
  /** Elimina un término; devuelve null si se eliminó (y recarga la lista) o el mensaje de error. */
  remove: (id: number) => Promise<string | null>;
}

/**
 * Lista de términos filtrados (`GET/POST/DELETE /v1/management/messaging/terms`). Sin `canRead` no hace ninguna petición.
 */
export function useForbiddenTerms(canRead: boolean): UseForbiddenTerms {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; terms?: ForbiddenTermResponse[]; error?: string; status?: number } | null>(null);
  const key = String(revision);
  const loading = canRead && result?.key !== key;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    managementMessagingService.listTerms(controller.signal)
      .then(terms => { if (!controller.signal.aborted) setResult({ key, terms }); })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: managementMessagingErrorMessage(error, 'listTerms'), status: managementMessagingHttpStatus(error) });
      });
    return () => controller.abort();
  }, [canRead, key]);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const add = useCallback(async (term: string): Promise<string | null> => {
    try {
      await managementMessagingService.addTerm(term);
      setRevision(n => n + 1);
      return null;
    } catch (error) {
      return managementMessagingErrorMessage(error, 'addTerm');
    }
  }, []);

  const remove = useCallback(async (id: number): Promise<string | null> => {
    try {
      await managementMessagingService.deleteTerm(id);
      setRevision(n => n + 1);
      return null;
    } catch (error) {
      return managementMessagingErrorMessage(error, 'deleteTerm');
    }
  }, []);

  const current = loading ? undefined : result ?? undefined;
  const terms = current?.terms ? toTermRows(current.terms) : null;
  return { loading, error: current?.error ?? null, forbidden: current?.status === 403, terms, reload, add, remove };
}
