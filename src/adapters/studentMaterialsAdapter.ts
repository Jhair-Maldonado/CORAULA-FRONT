/**
 * Materiales de clase del Alumno (FRONT #52), a partir de `GET /v1/student/section-courses` y
 * `GET /v1/student/section-courses/{id}/materials`. Funciones puras: fechas en es-PE y hora de Lima, sin ids, enums ni ISO
 * a la vista (R8). Tolera nulos (R11): nunca se inventa un dato, lo ausente se muestra como «Sin dato».
 * DECISION(#52): la agrupación es por mes de publicación (publishedAt) en hora de Lima; los materiales no tienen semana.
 */
import { formatFileSize, materialFormatLabel } from '@/lib/materialFormat';
import { NO_TEACHER } from '@/adapters/studentScheduleAdapter';
import type { StudentSectionCourse } from '@/types/studentPortalApi';
import type { ClassMaterial } from '@/types/teacherMaterialsApi';

export const NO_DATA = 'Sin dato';
const LIMA = 'America/Lima';
const dayFormat = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: LIMA });
const monthFormat = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: LIMA });
const monthKeyFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: LIMA });

/** Opciones del filtro de formato; «Todos» no filtra. */
export const MATERIAL_FORMAT_FILTERS = ['Todos', 'PDF', 'Word', 'PowerPoint'] as const;
export type MaterialFormatFilter = typeof MATERIAL_FORMAT_FILTERS[number];

export interface MaterialRow {
  /** Clave de React; no se muestra. */
  key: number;
  title: string;
  description: string | null;
  fileName: string;
  /** «PDF», «Word» o «PowerPoint». */
  formatLabel: string;
  sizeLabel: string;
  author: string;
  publishedLabel: string;
  /** Para `<time dateTime>`; null si la fecha no es válida. */
  publishedIso: string | null;
  /** `YYYY-MM` de Lima, solo para agrupar; no se muestra. */
  monthKey: string;
  monthLabel: string;
}

export interface MaterialMonthGroup { monthKey: string; monthLabel: string; rows: MaterialRow[] }

export interface CourseCard {
  sectionCourseId: number;
  name: string;
  teacherLabel: string;
}

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const present = (value: string | null | undefined): string | null => (typeof value === 'string' && value.trim() ? value : null);

/** Fecha válida, o null. */
function validDate(iso: string | null | undefined): Date | null {
  if (typeof iso !== 'string') return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toMaterialRow(m: ClassMaterial): MaterialRow {
  const published = validDate(m.publishedAt);
  return {
    key: m.id,
    title: present(m.title) ?? NO_DATA,
    description: present(m.description),
    fileName: present(m.file?.originalName) ?? NO_DATA,
    formatLabel: m.file?.mimeType ? materialFormatLabel(m.file.mimeType) : NO_DATA,
    sizeLabel: typeof m.file?.sizeBytes === 'number' && m.file.sizeBytes >= 0 ? formatFileSize(m.file.sizeBytes) : NO_DATA,
    author: present(m.authorTeacherName) ?? NO_DATA,
    publishedLabel: published ? dayFormat.format(published) : NO_DATA,
    publishedIso: published ? published.toISOString() : null,
    monthKey: published ? monthKeyFormat.format(published) : 'sin-fecha',
    monthLabel: published ? capitalize(monthFormat.format(published)) : 'Sin fecha',
  };
}

/** Filas del curso, la publicación más reciente primero. */
export function toMaterialRows(materials: readonly ClassMaterial[]): MaterialRow[] {
  return materials.map(toMaterialRow).sort((a, b) => (b.publishedIso ?? '').localeCompare(a.publishedIso ?? ''));
}

export function toCourseCard(course: StudentSectionCourse): CourseCard {
  return { sectionCourseId: course.sectionCourseId, name: present(course.name) ?? NO_DATA, teacherLabel: present(course.teacherName) ?? NO_TEACHER };
}

/** «1 archivo» / «N archivos»; null mientras el conteo no llega o falló (la tarjeta no muestra insignia). */
export function fileCountLabel(count: number | null | undefined): string | null {
  if (typeof count !== 'number') return null;
  return `${count} ${count === 1 ? 'archivo' : 'archivos'}`;
}

export interface MaterialFilter { format: MaterialFormatFilter; query: string }
export const NO_MATERIAL_FILTER: MaterialFilter = { format: 'Todos', query: '' };
export const isFiltering = (f: MaterialFilter) => f.format !== 'Todos' || f.query.trim() !== '';

const fold = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Filtro en el cliente: formato exacto y búsqueda por título sin distinguir mayúsculas ni tildes. */
export function filterMaterials(rows: readonly MaterialRow[], filter: MaterialFilter): MaterialRow[] {
  const query = fold(filter.query.trim());
  return rows.filter(r => (filter.format === 'Todos' || r.formatLabel === filter.format) && (!query || fold(r.title).includes(query)));
}

/** Agrupa por mes de publicación conservando el orden de las filas (los meses más recientes primero). */
export function groupByMonth(rows: readonly MaterialRow[]): MaterialMonthGroup[] {
  const groups: MaterialMonthGroup[] = [];
  for (const row of rows) {
    const group = groups.find(g => g.monthKey === row.monthKey);
    if (group) group.rows.push(row);
    else groups.push({ monthKey: row.monthKey, monthLabel: row.monthLabel, rows: [row] });
  }
  return groups;
}
