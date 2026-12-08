/**
 * Bandeja de incidencias de la Dirección (FRONT #209): del contrato `IncidentView` al modelo de la vista.
 * Funciones puras. Ningún campo visible expone ids, enums crudos ni fechas ISO (R8).
 */
import { SEVERITY_STYLE } from '@/adapters/guardianIncidentsAdapter';
import { toSectionLabels } from '@/adapters/teacherAssignmentAdapter';
import { formatLimaDateTime } from '@/services/padres/guardianIncidentsService';
import { GRAVEDADES_INCIDENCIA } from '@/types/incidenciasApi';
import type { SectionLabel } from '@/types/adminTeacher';
import type { GravedadIncidencia, IncidenciaResponse, IncidenciasPage, ManagementIncidentsQuery } from '@/types/incidenciasApi';
import type { SectionResponse } from '@/types/sectionApi';

export const SECTION_UNAVAILABLE = 'Sección no disponible';
export const NO_CODE = 'Sin código';
export const NO_ACTIONS = 'Sin acciones registradas';
export const INCIDENT_PAGE_SIZE = 20;

/** Filtros editables: texto vacío significa «sin filtro». */
export interface IncidentFilters {
  /** Id de la sección como texto (valor del `<select>`). */
  sectionId: string;
  severity: '' | GravedadIncidencia;
  /** YYYY-MM-DD (hora de Lima), tal cual lo entrega `<input type="date">`. */
  from: string;
  to: string;
}

export const EMPTY_INCIDENT_FILTERS: IncidentFilters = { sectionId: '', severity: '', from: '', to: '' };

/** Opciones del filtro de gravedad, en el orden en que se ofrecen (sin «Todas»). */
export const SEVERITY_OPTIONS: ReadonlyArray<{ value: GravedadIncidencia; label: string }> =
  GRAVEDADES_INCIDENCIA.map(value => ({ value, label: SEVERITY_STYLE[value].label }));

/** Etiqueta legible de una sección: «5° grado · Primaria · Sección A», o «Sección no disponible». */
function sectionText(label: SectionLabel | undefined): string {
  return label ? `${label.nivelGrado} · ${label.seccion}` : SECTION_UNAVAILABLE;
}

/** Opciones del filtro de sección a partir de las secciones del periodo vigente. */
export function toSectionOptions(sections: readonly SectionResponse[]): Array<{ value: string; label: string }> {
  const labels = toSectionLabels(sections);
  return sections.map(section => ({ value: String(section.id), label: sectionText(labels.get(section.id)) }));
}

/** Fila de la tabla. */
export interface IncidentRow {
  id: number;
  /** Fecha y hora de Lima: «06/10/2026 10:05». */
  dateLabel: string;
  studentName: string;
  /** Código del alumno, o «Sin código». */
  studentCode: string;
  sectionLabel: string;
  teacherName: string;
  location: string;
  severityLabel: string;
  badgeClassName: string;
}

export function toIncidentRow(incident: IncidenciaResponse, sectionLabels: ReadonlyMap<number, SectionLabel>): IncidentRow {
  const style = SEVERITY_STYLE[incident.severity];
  return {
    id: incident.id,
    dateLabel: formatLimaDateTime(incident.occurredAt),
    studentName: incident.studentName,
    studentCode: incident.studentCode?.trim() || NO_CODE,
    sectionLabel: sectionText(sectionLabels.get(incident.sectionId)),
    teacherName: incident.teacherName,
    location: incident.location,
    severityLabel: style.label,
    badgeClassName: style.badgeClassName,
  };
}

export interface IncidentsPageView {
  rows: IncidentRow[];
  page: number;
  totalElements: number;
  totalPages: number;
}

export function toIncidentsPageView(page: IncidenciasPage, sectionLabels: ReadonlyMap<number, SectionLabel>): IncidentsPageView {
  return {
    rows: page.content.map(incident => toIncidentRow(incident, sectionLabels)),
    page: page.page,
    totalElements: page.totalElements,
    totalPages: page.totalPages,
  };
}

/** Detalle de una incidencia listo para mostrar: sin ids ni ISO. */
export interface IncidentDetailView extends IncidentRow {
  description: string;
  /** Acciones tomadas, o «Sin acciones registradas». */
  actionsTaken: string;
  /** Fecha de registro en hora de Lima. */
  createdLabel: string;
}

export function toIncidentDetailView(incident: IncidenciaResponse, sectionLabels: ReadonlyMap<number, SectionLabel>): IncidentDetailView {
  return {
    ...toIncidentRow(incident, sectionLabels),
    description: incident.description,
    actionsTaken: incident.actionsTaken?.trim() || NO_ACTIONS,
    createdLabel: formatLimaDateTime(incident.createdAt),
  };
}

/** Error de los filtros editables, o null si se pueden aplicar. */
export function incidentFilterError(filters: IncidentFilters): string | null {
  if (filters.from && filters.to && filters.to < filters.from) return 'La fecha "Hasta" no puede ser anterior a "Desde".';
  return null;
}

/** Consulta del contrato: omite los filtros vacíos y usa `from`/`to` (no `dateFrom`/`dateTo`). */
export function toIncidentQuery(filters: IncidentFilters, page: number, size: number = INCIDENT_PAGE_SIZE): ManagementIncidentsQuery {
  const query: ManagementIncidentsQuery = { page, size };
  if (filters.sectionId) query.sectionId = Number(filters.sectionId);
  if (filters.severity) query.severity = filters.severity;
  if (filters.from) query.from = filters.from;
  if (filters.to) query.to = filters.to;
  return query;
}

/** true si hay algún filtro aplicado (decide el texto del estado vacío). */
export function hasIncidentFilters(filters: IncidentFilters): boolean {
  return !!(filters.sectionId || filters.severity || filters.from || filters.to);
}
