/**
 * Horario del Alumno (FRONT #171 y #172), calculado a partir de `GET /v1/student/schedule`. Funciones puras: reciben el
 * día de Lima (`YYYY-MM-DD`) y los minutos desde la medianoche de Lima, así que no dependen de la zona del navegador.
 * No se inventa ningún dato: sin docente se muestra «Sin docente asignado» y sin aula se omite la fila.
 * DECISION(#171): los feriados no se consideran; «siguiente clase» es el siguiente día de lunes a viernes con bloques.
 */
import { addDays } from '@/lib/gradeWindowContract';
import { SCHOOL_DAYS, type SchoolDay, type StudentScheduleBlock } from '@/types/studentPortalApi';

export { SCHOOL_DAYS };

export const SCHOOL_DAY_SHORT: Record<SchoolDay, string> = { LUNES: 'Lun', MARTES: 'Mar', MIERCOLES: 'Mié', JUEVES: 'Jue', VIERNES: 'Vie' };
export const SCHOOL_DAY_LONG: Record<SchoolDay, string> = { LUNES: 'Lunes', MARTES: 'Martes', MIERCOLES: 'Miércoles', JUEVES: 'Jueves', VIERNES: 'Viernes' };
export const NO_TEACHER = 'Sin docente asignado';
/** Máximo de días que se miran hacia adelante para encontrar la siguiente clase. */
export const NEXT_CLASS_LOOKAHEAD_DAYS = 7;

const WEEKDAY_BY_UTC_INDEX: Record<number, SchoolDay> = { 1: 'LUNES', 2: 'MARTES', 3: 'MIERCOLES', 4: 'JUEVES', 5: 'VIERNES' };

/** Día escolar (lunes a viernes) de una fecha `YYYY-MM-DD`; `null` en sábado, domingo o fecha inválida. */
export function schoolDayOf(day: string): SchoolDay | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : WEEKDAY_BY_UTC_INDEX[date.getUTCDay()] ?? null;
}

/** Minutos desde la medianoche de una hora `HH:mm`. */
export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

const byTime = (a: StudentScheduleBlock, b: StudentScheduleBlock) => toMinutes(a.startTime) - toMinutes(b.startTime) || toMinutes(a.endTime) - toMinutes(b.endTime) || a.id - b.id;

/** Fila de la grilla: una hora de inicio y, por cada día de lunes a viernes, los cursos que empiezan a esa hora. */
export interface ScheduleRow {
  startTime: string;
  /** Cinco entradas (Lun a Vie); vacía = celda sin clase («—»). */
  cells: string[][];
}

/** Agrupa los bloques por hora de inicio, de la más temprana a la más tardía. */
export function buildScheduleRows(blocks: StudentScheduleBlock[]): ScheduleRow[] {
  const rows = new Map<string, ScheduleRow>();
  for (const block of [...blocks].sort(byTime)) {
    const row = rows.get(block.startTime) ?? { startTime: block.startTime, cells: SCHOOL_DAYS.map((): string[] => []) };
    row.cells[SCHOOL_DAYS.indexOf(block.day)].push(block.courseName);
    rows.set(block.startTime, row);
  }
  return [...rows.values()];
}

/** «Horario 08:00 – 14:00» con la hora de inicio más temprana y la de fin más tardía; `null` sin bloques. */
export function scheduleShiftLabel(blocks: StudentScheduleBlock[]): string | null {
  if (blocks.length === 0) return null;
  const start = blocks.reduce((min, b) => (toMinutes(b.startTime) < toMinutes(min) ? b.startTime : min), blocks[0].startTime);
  const end = blocks.reduce((max, b) => (toMinutes(b.endTime) > toMinutes(max) ? b.endTime : max), blocks[0].endTime);
  return `Horario ${start} – ${end}`;
}

/** Una clase lista para mostrar. */
export interface ClassView {
  key: number;
  courseName: string;
  teacherLabel: string;
  /** «08:00 – 09:30». */
  timeLabel: string;
  startTime: string;
  day: SchoolDay;
  /** `null` si el backend no informa aula: la fila se omite. */
  classroom: string | null;
  /** La clase está en curso en este momento. */
  current: boolean;
}

function toClassView(block: StudentScheduleBlock, current: boolean): ClassView {
  return {
    key: block.id, courseName: block.courseName, teacherLabel: block.teacherName?.trim() || NO_TEACHER,
    timeLabel: `${block.startTime} – ${block.endTime}`, startTime: block.startTime, day: block.day, classroom: block.classroom?.trim() || null, current,
  };
}

export type NextClassKind = 'current' | 'next' | 'later';

export interface NextClass {
  kind: NextClassKind;
  /** «En curso», «Siguiente» o «{Día} {hora}» (otro día). */
  badge: string;
  item: ClassView;
}

export interface ScheduleOutlook {
  /** Clase en curso o la siguiente; `null` si no hay ningún bloque en los próximos 7 días. */
  featured: NextClass | null;
  /** Bloques de hoy que empiezan después de ahora, sin repetir la destacada. */
  laterToday: ClassView[];
  /** Clases de hoy que aún no terminaron (la actual y las que siguen), de la más temprana a la más tardía. */
  remainingToday: ClassView[];
}

/**
 * Clase actual (bloque de hoy con inicio ≤ ahora < fin), siguiente (primer bloque de hoy que empieza después; si no,
 * el primero del siguiente día hábil con bloques, hasta 7 días) y las clases que quedan hoy.
 * @param today Fecha de Lima (`YYYY-MM-DD`).
 * @param minutes Minutos desde la medianoche de Lima.
 */
export function buildScheduleOutlook(blocks: StudentScheduleBlock[], today: string, minutes: number): ScheduleOutlook {
  const todayDay = schoolDayOf(today);
  const todayBlocks = todayDay ? blocks.filter(b => b.day === todayDay).sort(byTime) : [];
  const current = todayBlocks.find(b => toMinutes(b.startTime) <= minutes && minutes < toMinutes(b.endTime)) ?? null;
  const upcoming = todayBlocks.filter(b => toMinutes(b.startTime) > minutes);
  const remainingToday = todayBlocks.filter(b => toMinutes(b.endTime) > minutes).map(b => toClassView(b, b === current));

  let featured: NextClass | null = null;
  if (current) featured = { kind: 'current', badge: 'En curso', item: toClassView(current, true) };
  else if (upcoming.length > 0) featured = { kind: 'next', badge: 'Siguiente', item: toClassView(upcoming[0], false) };
  else {
    for (let offset = 1; offset <= NEXT_CLASS_LOOKAHEAD_DAYS && !featured; offset++) {
      const day = schoolDayOf(addDays(today, offset));
      const first = day ? blocks.filter(b => b.day === day).sort(byTime)[0] : undefined;
      if (first) featured = { kind: 'later', badge: `${SCHOOL_DAY_LONG[first.day]} ${first.startTime}`, item: toClassView(first, false) };
    }
  }

  const featuredKey = featured?.item.key;
  const laterToday = upcoming.filter(b => b.id !== featuredKey).map(b => toClassView(b, false));
  return { featured, laterToday, remainingToday };
}
