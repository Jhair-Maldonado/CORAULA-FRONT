/**
 * Inicio del Alumno (FRONT #171): indicadores y gráfico calculados con las respuestas de `/v1/student/*`.
 * Funciones puras. No se calcula ningún promedio general ni porcentaje: solo conteos y notas que entrega el backend.
 */
import { monthRange } from '@/adapters/guardianAttendanceCalendarAdapter';
import { SCHOOL_DAY_LONG, type ScheduleOutlook } from '@/adapters/studentScheduleAdapter';
import { formatDayLong } from '@/lib/limaClock';
import { isFailingGrade } from '@/services/padres/guardianReportService';
import type { StudentAttendanceResponse, StudentBimesterReport, StudentPublishedBimester } from '@/types/studentPortalApi';

/** Texto del indicador de libretas cuando no hay ninguna publicada. */
export const NO_PUBLISHED_REPORTS = 'Sin libretas publicadas';
/** Umbral de la línea de referencia del gráfico: el mismo del backend (nota menor que 11 = en riesgo). */
export const PASSING_GRADE = 11;

/** Rango «día 1 del mes a hoy» (hora de Lima). Con `today` = día 1, desde y hasta son el mismo día. */
export function currentMonthRange(today: string): { from: string; to: string } {
  const [year, month] = today.split('-').map(Number);
  return monthRange(year, month, today) ?? { from: today, to: today };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export interface HomeKpi {
  value: string;
  /** Segunda línea del indicador; `null` si no hay nada que decir. */
  subtitle: string | null;
}

/**
 * Asistencia del mes: «{presentes} de {total} sesiones» y, debajo, inasistencias sin justificar (INASISTENCIA y no
 * justificada) y tardanzas. Sin sesiones registradas el valor es «Sin sesiones».
 */
export function attendanceKpi(attendance: StudentAttendanceResponse): HomeKpi {
  const { summary, records } = attendance;
  if (summary.total === 0) return { value: 'Sin sesiones', subtitle: 'Aún no hay sesiones registradas este mes' };
  const unjustified = records.filter(r => r.status === 'INASISTENCIA' && !r.justified).length;
  return {
    value: `${summary.present} de ${summary.total} sesiones`,
    subtitle: `${plural(unjustified, 'inasistencia sin justificar', 'inasistencias sin justificar')} · ${plural(summary.late, 'tardanza', 'tardanzas')}`,
  };
}

/** Última libreta publicada: nombre del bimestre, y «periodo · fecha de publicación» (es-PE). `null` si no hay libretas. */
export function reportKpi(published: StudentPublishedBimester | null): HomeKpi {
  if (!published) return { value: NO_PUBLISHED_REPORTS, subtitle: null };
  const date = formatDayLong(published.publishedAt.slice(0, 10));
  return { value: published.name, subtitle: [published.academicPeriodName, date].filter(Boolean).join(' · ') };
}

export interface CourseGradePoint {
  curso: string;
  nota: number;
  aprobado: boolean;
}

/** Nota por curso de la libreta; los cursos sin nota (`null`) no se grafican. */
export function courseGradePoints(report: StudentBimesterReport): CourseGradePoint[] {
  return report.courses
    .filter((c): c is typeof c & { grade: number } => c.grade !== null)
    .map(c => ({ curso: c.name, nota: c.grade, aprobado: !isFailingGrade(c.grade) }));
}

/** Indicador «Clase actual o siguiente». */
export function classKpi(outlook: ScheduleOutlook | null): HomeKpi {
  const featured = outlook?.featured;
  if (!featured) return { value: 'Sin clases', subtitle: 'Tu sección aún no tiene horario publicado' };
  const { item, kind } = featured;
  const when = kind === 'later' ? `${SCHOOL_DAY_LONG[item.day]} ${item.timeLabel}` : `${featured.badge} · ${item.timeLabel}`;
  return { value: item.courseName, subtitle: when };
}

/** «5 cursos» / «1 curso». */
export function coursesKpi(count: number): HomeKpi {
  return { value: plural(count, 'Curso', 'Cursos'), subtitle: null };
}
