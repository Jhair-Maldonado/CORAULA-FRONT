/**
 * Libreta del Alumno (FRONT #174). Funciones puras sobre `GET /v1/student/bimesters/published` y
 * `/bimesters/{id}/report`. Las notas se muestran tal como las entrega el backend (`formatReportGrade`, umbral de
 * `isFailingGrade`): no se calcula ningún promedio, tendencia ni corte. Sin nota (`null`) se muestra «—» sin color.
 */
import { formatLimaDate, formatReportGrade, isFailingGrade } from '@/services/padres/guardianReportService';
import type { StudentBimesterReport, StudentPublishedBimester } from '@/types/studentPortalApi';

export const ALL_COURSES = 'Todos los cursos';
/** Aviso cuando la libreta o el PDF dejaron de estar publicados. */
export const REPORT_UNAVAILABLE_NOTICE = 'Esta libreta ya no está disponible';

export interface BimesterOption {
  bimesterId: number;
  /** «{name} · {academicPeriodName}»; único dentro de la lista. */
  label: string;
}

/**
 * Opciones del selector en el orden recibido (la primera es la libreta más reciente y es la que se abre por defecto).
 * Un bimestre repetido se descarta y una etiqueta repetida se distingue con « (2)», « (3)»… para que `label` sea único.
 */
export function bimesterOptions(published: StudentPublishedBimester[]): BimesterOption[] {
  const seenIds = new Set<number>();
  const seenLabels = new Map<string, number>();
  const options: BimesterOption[] = [];
  for (const b of published) {
    if (seenIds.has(b.bimesterId)) continue;
    seenIds.add(b.bimesterId);
    const base = `${b.name} · ${b.academicPeriodName}`;
    const times = (seenLabels.get(base) ?? 0) + 1;
    seenLabels.set(base, times);
    options.push({ bimesterId: b.bimesterId, label: times === 1 ? base : `${base} (${times})` });
  }
  return options;
}

/** Bimestre a mostrar: el elegido si sigue publicado; si no, el primero de la lista; `null` sin libretas. */
export function resolveBimester(options: BimesterOption[], chosen: number | null): number | null {
  if (chosen !== null && options.some(o => o.bimesterId === chosen)) return chosen;
  return options[0]?.bimesterId ?? null;
}

export interface GradeCell {
  /** «15», «10,50» o «—». */
  label: string;
  /** Nota menor que 11 (se resalta); `null` nunca se resalta. */
  failing: boolean;
  hasGrade: boolean;
}

export function gradeCell(grade: number | null): GradeCell {
  return { label: formatReportGrade(grade), failing: isFailingGrade(grade), hasGrade: grade !== null };
}

export interface CourseRow {
  key: string;
  courseName: string;
  areaName: string;
  criteria: Array<{ name: string; grade: GradeCell }>;
  final: GradeCell;
}

/** Cursos de la libreta; `course` distinto de «Todos los cursos» deja solo ese curso. */
export function courseRows(report: StudentBimesterReport, course: string = ALL_COURSES): CourseRow[] {
  return report.courses
    .filter(c => course === ALL_COURSES || c.name === course)
    .map((c, i) => ({
      key: `${c.areaName}-${c.name}-${i}`,
      courseName: c.name,
      areaName: c.areaName,
      criteria: c.criteria.map(k => ({ name: k.name, grade: gradeCell(k.grade) })),
      final: gradeCell(c.grade),
    }));
}

/** «Todos los cursos» y los nombres de curso de la libreta, sin repetir. */
export function courseFilterOptions(report: StudentBimesterReport | null): string[] {
  return [ALL_COURSES, ...Array.from(new Set((report?.courses ?? []).map(c => c.name)))];
}

export interface AreaRow { key: string; name: string; grade: GradeCell }

/** «Resumen por área» (`areas` de la libreta). */
export function areaRows(report: StudentBimesterReport): AreaRow[] {
  return report.areas.map((a, i) => ({ key: `${a.name}-${i}`, name: a.name, grade: gradeCell(a.grade) }));
}

/** «Publicada el 09/10/2026» (fecha de Lima). */
export function publishedBadge(report: StudentBimesterReport): string {
  return `Publicada el ${formatLimaDate(report.publishedAt)}`;
}
