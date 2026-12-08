'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  EMPTY_INCIDENT_FILTERS,
  INCIDENT_PAGE_SIZE,
  incidentFilterError,
  toIncidentDetailView,
  toIncidentQuery,
  toIncidentsPageView,
  toSectionOptions,
  type IncidentDetailView,
  type IncidentFilters,
  type IncidentsPageView,
} from '@/adapters/managementIncidentsAdapter';
import { toSectionLabels } from '@/adapters/teacherAssignmentAdapter';
import { academicPeriodsService } from '@/services/admin/academicPeriodsService';
import { defaultAcademicPeriod } from '@/services/admin/dailyAttendanceService';
import { sectionsService } from '@/services/admin/sectionsService';
import {
  managementIncidentErrorMessage,
  managementIncidentHttpStatus,
  managementIncidentsService,
} from '@/services/management/managementIncidentsService';
import type { SectionLabel } from '@/types/adminTeacher';
import type { IncidenciaResponse, IncidenciasPage } from '@/types/incidenciasApi';
import type { SectionResponse } from '@/types/sectionApi';

const NO_LABELS: ReadonlyMap<number, SectionLabel> = new Map();

export interface UseManagementIncidents {
  /** Filtros que el usuario está editando (aún no aplicados). */
  filters: IncidentFilters;
  setFilters: (next: IncidentFilters) => void;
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
  data: IncidentsPageView | null;
  /** true si hay algún filtro aplicado (decide el texto del estado vacío). */
  filtered: boolean;
  /** Opciones del selector de sección (solo el periodo vigente). */
  sectionOptions: Array<{ value: string; label: string }>;
  /** Aviso si no se pudieron cargar las secciones; el filtro queda deshabilitado y la lista sigue funcionando. */
  sectionsNotice: string | null;
  sectionLabels: ReadonlyMap<number, SectionLabel>;
}

type ListResult = { key: string; page?: IncidenciasPage; error?: string; status?: number };
type SectionsResult = { options: Array<{ value: string; label: string }>; labels: ReadonlyMap<number, SectionLabel>; notice: string | null };

// DECISION(#209): el selector ofrece solo las secciones del periodo vigente (como el dashboard); la columna «Sección» se resuelve
// con todas las secciones, porque una incidencia puede pertenecer a un periodo anterior. Si no se encuentra, «Sección no disponible».
async function loadSections(): Promise<SectionsResult> {
  const [periods, all] = await Promise.allSettled([academicPeriodsService.list(), sectionsService.list()]);
  if (all.status === 'rejected') {
    return { options: [], labels: NO_LABELS, notice: 'No se pudieron cargar las secciones; el filtro por sección no está disponible.' };
  }
  const labels = toSectionLabels(all.value);
  if (periods.status === 'rejected') {
    return { options: [], labels, notice: 'No se pudo determinar el periodo vigente; el filtro por sección no está disponible.' };
  }
  const period = defaultAcademicPeriod(periods.value);
  if (!period) return { options: [], labels, notice: 'No hay un periodo académico vigente; el filtro por sección no está disponible.' };
  const current: SectionResponse[] = all.value.filter(section => section.academicPeriodId === period.id && section.active);
  return { options: toSectionOptions(current), labels, notice: null };
}

/**
 * Estado de la bandeja «Incidencias» de la Dirección (FRONT #209): consulta paginada con filtros editables y aplicados,
 * cancelación de peticiones obsoletas y carga de secciones en paralelo. Sin `canRead` no llama a ningún servicio.
 *
 * Endpoints (vía servicios): `GET /v1/management/incidents`, `GET /v1/management/academic-periods` y `GET /v1/management/sections`.
 */
export function useManagementIncidents(canRead: boolean): UseManagementIncidents {
  const [filters, setFilters] = useState<IncidentFilters>(EMPTY_INCIDENT_FILTERS);
  const [filterMessage, setFilterMessage] = useState<string | null>(null);
  const [query, setQuery] = useState<{ filters: IncidentFilters; page: number }>({ filters: EMPTY_INCIDENT_FILTERS, page: 0 });
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ListResult | null>(null);
  const [sections, setSections] = useState<SectionsResult | null>(null);

  const key = JSON.stringify([query, revision]);
  const loading = canRead && result?.key !== key;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    managementIncidentsService.list(toIncidentQuery(query.filters, query.page, INCIDENT_PAGE_SIZE), controller.signal)
      .then(page => { if (!controller.signal.aborted) setResult({ key, page }); })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: managementIncidentErrorMessage(error), status: managementIncidentHttpStatus(error) });
      });
    return () => controller.abort();
  }, [canRead, query, key]);

  useEffect(() => {
    if (!canRead) return;
    let current = true;
    loadSections().then(loaded => { if (current) setSections(loaded); });
    return () => { current = false; };
  }, [canRead]);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const apply = useCallback(() => {
    const message = incidentFilterError(filters);
    setFilterMessage(message);
    if (message) return;
    setQuery({ filters, page: 0 });
    setRevision(n => n + 1);
  }, [filters]);

  const clear = useCallback(() => {
    setFilters(EMPTY_INCIDENT_FILTERS);
    setFilterMessage(null);
    setQuery({ filters: EMPTY_INCIDENT_FILTERS, page: 0 });
    setRevision(n => n + 1);
  }, []);

  const goToPage = useCallback((page: number) => setQuery(previous => ({ ...previous, page: Math.max(0, page) })), []);

  const labels = sections?.labels ?? NO_LABELS;
  const current = loading ? undefined : result ?? undefined;
  const data = current?.page ? toIncidentsPageView(current.page, labels) : null;
  const { sectionId, severity, from, to } = query.filters;

  return {
    filters, setFilters, filterMessage, apply, clear, goToPage, reload,
    loading,
    error: current?.error ?? null,
    forbidden: current?.status === 403,
    data,
    filtered: !!(sectionId || severity || from || to),
    sectionOptions: sections?.options ?? [],
    sectionsNotice: sections?.notice ?? null,
    sectionLabels: labels,
  };
}

export interface UseIncidentDetail {
  loading: boolean;
  error: string | null;
  /** El backend respondió 404: la incidencia ya no existe. */
  notFound: boolean;
  detail: IncidentDetailView | null;
  reload: () => void;
}

/**
 * Detalle de una incidencia para el modal (`GET /v1/management/incidents/{id}`). Cambiar de id o desmontar cancela la lectura en curso.
 * Con `id` nulo no llama al servicio.
 */
export function useIncidentDetail(id: number | null, sectionLabels: ReadonlyMap<number, SectionLabel>): UseIncidentDetail {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; incident?: IncidenciaResponse; error?: string; status?: number } | null>(null);
  const key = `${id}|${revision}`;
  const loading = id !== null && result?.key !== key;

  useEffect(() => {
    if (id === null) return;
    const controller = new AbortController();
    managementIncidentsService.detail(id, controller.signal)
      .then(incident => { if (!controller.signal.aborted) setResult({ key, incident }); })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: managementIncidentErrorMessage(error, 'detail'), status: managementIncidentHttpStatus(error) });
      });
    return () => controller.abort();
  }, [id, key]);

  const reload = useCallback(() => setRevision(n => n + 1), []);
  const current = loading ? undefined : result ?? undefined;
  const detail = current?.incident ? toIncidentDetailView(current.incident, sectionLabels) : null;

  return { loading, error: current?.error ?? null, notFound: current?.status === 404, detail, reload };
}
