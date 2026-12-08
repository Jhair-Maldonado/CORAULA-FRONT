'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { isCancel } from 'axios';
import { adaptGuardianIncidents, type IncidentView } from '@/adapters/guardianIncidentsAdapter';
import { guardianIncidentsErrorMessage, guardianIncidentsService, incidentsDefaultRange, limaDay } from '@/services/padres/guardianIncidentsService';

/** Cuántas incidencias muestra el Resumen. */
export const RECENT_INCIDENTS_SIZE = 3;

export interface RecentIncidentsState {
  /** Las últimas incidencias (hasta 3), de la más reciente a la más antigua. */
  items: IncidentView[];
  /** `totalElements` del backend: todas las del rango (30 días). */
  total: number;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

type Load = { key: string; items: IncidentView[]; total: number } | { key: string; error: string };

/**
 * Últimas 3 incidencias del hijo en los últimos 30 días: `GET .../incidents?page=0&size=3`. Sin filtros en la URL
 * (a diferencia de `useGuardianIncidents`, que vive en `/padre/incidencias`). Cancelable: cambiar de hijo o
 * recargar aborta la petición anterior y se ignora su respuesta.
 *
 * @param studentId hijo activo, o null si no hay (no se hace ninguna petición).
 * @param today solo se inyecta en pruebas.
 */
export function useGuardianRecentIncidents(studentId: string | null, today: string = limaDay()): RecentIncidentsState {
  const range = useMemo(() => incidentsDefaultRange(today), [today]);
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<Load | null>(null);
  const key = studentId ? `${studentId}|${range.from}|${range.to}|${reloads}` : null;

  useEffect(() => {
    if (!key || !studentId) return;
    const controller = new AbortController();
    guardianIncidentsService.list(studentId, range.from, range.to, 0, RECENT_INCIDENTS_SIZE, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        const view = adaptGuardianIncidents(page);
        setResult({ key, items: view.items.slice(0, RECENT_INCIDENTS_SIZE), total: view.kpis.total });
      })
      .catch(cause => {
        if (controller.signal.aborted || isCancel(cause)) return;
        setResult({ key, error: guardianIncidentsErrorMessage(cause) });
      });
    return () => controller.abort();
  }, [key, studentId, range.from, range.to]);

  const reload = useCallback(() => setReloads(n => n + 1), []);
  const current = result && result.key === key ? result : null;
  return {
    items: current && 'items' in current ? current.items : [],
    total: current && 'items' in current ? current.total : 0,
    loading: !!key && !current,
    error: current && 'error' in current ? current.error : null,
    reload,
  };
}
