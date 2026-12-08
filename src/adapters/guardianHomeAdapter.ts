/**
 * Inicio del apoderado (FRONT #214): del contrato de libretas y de asistencia al modelo del panel del hijo activo.
 * Funciones puras y tolerantes a nulos (R11). No se inventa ningún dato: todo sale de
 * `GET .../bimesters/published`, `GET .../bimesters/{id}/report` y `GET .../attendance`.
 *
 * DECISION(#214): el valor de cada bimestre es el promedio simple de las notas finales de curso (`courses[].grade`),
 * ignorando los cursos sin nota (null) y redondeado a 1 decimal. Es referencial: no pondera por horas ni por área.
 * Un bimestre sin ninguna nota no tiene punto ni promedio.
 */
import { GUARDIAN_NOT_GUARDIAN } from '@/services/padres/guardianErrors';
import { formatLimaDate, isFailingGrade } from '@/services/padres/guardianReportService';
import type { GuardianAttendanceResponse } from '@/types/guardianAttendanceApi';
import type { GuardianBimesterReport, GuardianPublishedBimester } from '@/types/guardianReportApi';

/** Texto fijo del gráfico: aclara que el promedio no es el oficial. */
export const AVERAGE_CAPTION = 'Promedio simple de los cursos (referencial)';

/** Estado de la libreta de un bimestre publicado. */
export type ReportEntry =
  | { bimester: GuardianPublishedBimester; status: 'loading' }
  | { bimester: GuardianPublishedBimester; status: 'ok'; report: GuardianBimesterReport }
  | { bimester: GuardianPublishedBimester; status: 'error'; message: string; retryable: boolean };

type OkEntry = Extract<ReportEntry, { status: 'ok' }>;
type PendingEntry = Exclude<ReportEntry, { status: 'ok' }>;

const isGrade = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Un error solo se reintenta si no es de permisos: con 403 repetir la petición no cambia nada. */
export function canRetryMessage(message: string | null | undefined): boolean {
  return message !== GUARDIAN_NOT_GUARDIAN;
}

/** «Bimestre 3»; con más de un periodo, se agrega el nombre del periodo para distinguirlos. */
export function bimesterLabel(bimester: GuardianPublishedBimester, multiPeriod: boolean): string {
  const base = `Bimestre ${bimester.number}`;
  return multiPeriod && bimester.academicPeriodName ? `${base} (${bimester.academicPeriodName})` : base;
}

/** true si los bimestres publicados pertenecen a más de un periodo académico. */
export function hasMultiplePeriods(bimesters: readonly GuardianPublishedBimester[] | null | undefined): boolean {
  return new Set((bimesters ?? []).map(bimester => bimester.academicPeriodId)).size > 1;
}

/** «No se pudo cargar la libreta del Bimestre 2.»; con varios periodos, «… del Bimestre 2 (2025).». */
export function reportFailureMessage(bimester: GuardianPublishedBimester, multiPeriod = false): string {
  return `No se pudo cargar la libreta del ${bimesterLabel(bimester, multiPeriod)}.`;
}

/** Notas finales de curso no nulas de una libreta. */
function courseGrades(report: GuardianBimesterReport | null | undefined): number[] {
  return (report?.courses ?? []).map(course => course?.grade).filter(isGrade);
}

/** Promedio simple de las notas de curso no nulas, a 1 decimal (mitades hacia arriba); null si no hay ninguna. */
export function simpleAverage(report: GuardianBimesterReport | null | undefined): number | null {
  const grades = courseGrades(report);
  if (grades.length === 0) return null;
  const mean = grades.reduce((sum, grade) => sum + grade, 0) / grades.length;
  return Math.round(mean * 10 + 1e-9) / 10;
}

/** «14,5»; «—» si no hay promedio. */
export function formatAverage(value: number | null | undefined): string {
  return isGrade(value) ? value.toFixed(1).replace('.', ',') : '—';
}

/** Libretas cargadas. */
export function okEntries(entries: readonly ReportEntry[] | null | undefined): OkEntry[] {
  return (entries ?? []).filter((entry): entry is OkEntry => entry.status === 'ok');
}

/** Libretas que no cargaron o se están reintentando. */
export function failedEntries(entries: readonly ReportEntry[] | null | undefined): PendingEntry[] {
  return (entries ?? []).filter((entry): entry is PendingEntry => entry.status !== 'ok');
}

/** Orden cronológico (del más antiguo al más reciente): el backend entrega los publicados del más reciente al más antiguo. */
export function chronological<T>(list: readonly T[] | null | undefined): T[] {
  return [...(list ?? [])].reverse();
}

function bimesterTitle(entry: ReportEntry, multiPeriod: boolean): string {
  return bimesterLabel(entry.bimester, multiPeriod);
}

export interface ChartPoint {
  key: string;
  /** Marca corta del eje: «Bim. 3». */
  shortLabel: string;
  /** Nombre completo para el tooltip y el texto alternativo. */
  label: string;
  average: number;
}

/** Un punto por bimestre publicado cuya libreta cargó y tiene al menos una nota, del más antiguo al más reciente. */
export function buildChartPoints(entries: readonly ReportEntry[] | null | undefined): ChartPoint[] {
  const all = entries ?? [];
  const multi = hasMultiplePeriods(all.map(entry => entry.bimester));
  const points: ChartPoint[] = [];
  for (const entry of chronological(all)) {
    if (entry.status !== 'ok') continue;
    const average = simpleAverage(entry.report);
    if (average === null) continue;
    points.push({
      key: String(entry.bimester.bimesterId),
      shortLabel: `Bim. ${entry.bimester.number}`,
      label: bimesterTitle(entry, multi),
      average,
    });
  }
  return points;
}

/** Con un solo punto se dibuja el punto sin línea de tendencia. */
export function hasTrendLine(points: readonly ChartPoint[]): boolean {
  return points.length > 1;
}

export interface GradeColumn {
  key: string;
  label: string;
}

export interface GradeRow {
  key: string;
  areaName: string;
  courseName: string;
  /** Una nota por columna; null = el curso no tiene nota (o no existe) en ese bimestre. */
  cells: (number | null)[];
}

export interface GradeTable {
  columns: GradeColumn[];
  rows: GradeRow[];
}

/**
 * Tabla de cursos con una columna por bimestre publicado cuya libreta cargó. Los cursos no tienen id: se emparejan
 * entre bimestres por (areaName, name). Orden: área y luego curso, con `localeCompare('es')`.
 *
 * DECISION(#214): la libreta no trae un id de curso, así que el emparejamiento por (areaName, name) es una convención:
 * dos cursos con el mismo área y nombre se tratarían como el mismo (se conserva la primera nota no nula).
 */
export function buildGradeTable(entries: readonly ReportEntry[] | null | undefined): GradeTable {
  const all = entries ?? [];
  const multi = hasMultiplePeriods(all.map(entry => entry.bimester));
  const loaded = okEntries(chronological(all));
  const columns = loaded.map(entry => ({ key: String(entry.bimester.bimesterId), label: bimesterTitle(entry, multi) }));
  const rows = new Map<string, GradeRow>();
  loaded.forEach((entry, column) => {
    for (const course of entry.report?.courses ?? []) {
      const areaName = course?.areaName ?? '';
      const courseName = course?.name ?? '';
      const key = `${areaName}\u0000${courseName}`;
      let row = rows.get(key);
      if (!row) {
        row = { key, areaName, courseName, cells: loaded.map(() => null) };
        rows.set(key, row);
      }
      if (row.cells[column] === null && isGrade(course?.grade)) row.cells[column] = course.grade;
    }
  });
  const sorted = [...rows.values()].sort((a, b) => a.areaName.localeCompare(b.areaName, 'es') || a.courseName.localeCompare(b.courseName, 'es'));
  return { columns, rows: sorted };
}

export interface LatestReportCard {
  /** «Bimestre 3». */
  label: string;
  /** «09/10/2026», fecha de Lima. */
  publishedOn: string;
}

/** Bimestre publicado más reciente (el primero de la lista del backend). Sin publicados: null. */
export function latestReportCard(published: readonly GuardianPublishedBimester[] | null | undefined): LatestReportCard | null {
  const latest = published?.[0];
  if (!latest) return null;
  return { label: `Bimestre ${latest.number}`, publishedOn: latest.publishedAt ? formatLimaDate(latest.publishedAt) : '—' };
}

export type GradeKpis =
  | { status: 'none' }
  | { status: 'unavailable'; bimestreLabel: string }
  | { status: 'ok'; bimestreLabel: string; average: number | null; atRisk: number };

/**
 * KPI de calificaciones del último bimestre publicado: promedio simple y cursos en riesgo (nota menor que 11, la misma regla de
 * `childGradeSummary`, con `isFailingGrade`). Si la libreta de ese bimestre no cargó, no se sustituye por otra: `unavailable`.
 */
export function latestGradeKpis(entries: readonly ReportEntry[] | null | undefined): GradeKpis {
  const latest = entries?.[0];
  if (!latest) return { status: 'none' };
  const bimestreLabel = `Bimestre ${latest.bimester.number}`;
  if (latest.status !== 'ok') return { status: 'unavailable', bimestreLabel };
  return { status: 'ok', bimestreLabel, average: simpleAverage(latest.report), atRisk: courseGrades(latest.report).filter(isFailingGrade).length };
}

/**
 * Porcentaje de asistencias (solo PRESENTE) sobre las sesiones del rango, como en `ResumenAsistencia`.
 * Sin sesiones registradas: null.
 */
export function attendancePercentOrNull(summary: GuardianAttendanceResponse['summary'] | null | undefined): number | null {
  if (!summary || !isGrade(summary.total) || summary.total <= 0) return null;
  return Math.round(((summary.present ?? 0) / summary.total) * 100);
}
