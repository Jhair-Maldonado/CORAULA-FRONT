/**
 * Asistencia propia del Alumno (FRONT #173). Funciones puras sobre `GET /v1/student/attendance`, que devuelve una fila
 * por sesión. Se reutilizan `monthRange`, `shiftMonth` y `monthLabel` del calendario del apoderado; el calendario es
 * propio porque aquel arrastra textos de acciones del apoderado («Se puede justificar», «plazo vencido»). No hay
 * porcentaje, hora de llegada ni método de marcación: el backend no los entrega (R3).
 */
import { monthLabel, monthRange, shiftMonth } from '@/adapters/guardianAttendanceCalendarAdapter';
import { formatLimaDay } from '@/lib/limaClock';
import type { StudentAttendanceRecord, StudentAttendanceResponse } from '@/types/studentPortalApi';

export { monthLabel };

/** Mes calendario: `month` de 1 a 12. */
export interface MonthRef { year: number; month: number }

/**
 * DECISION(#173): el alumno navega desde enero del año actual (Lima) hasta el mes actual; nunca un mes futuro.
 * El backend no rechaza fechas futuras (recorta a hoy), así que el límite se aplica aquí.
 */
export function monthBounds(today: string): { first: MonthRef; last: MonthRef } {
  const [year, month] = today.split('-').map(Number);
  return { first: { year, month: 1 }, last: { year, month } };
}

const monthIndex = (m: MonthRef): number => m.year * 12 + m.month;

/** Lleva un mes al rango navegable. */
export function clampMonth(selected: MonthRef, today: string): MonthRef {
  const { first, last } = monthBounds(today);
  if (monthIndex(selected) < monthIndex(first)) return first;
  if (monthIndex(selected) > monthIndex(last)) return last;
  return selected;
}

/** «‹» se deshabilita en enero y «›» en el mes actual. */
export function monthNavigation(selected: MonthRef, today: string): { canPrev: boolean; canNext: boolean } {
  const { first, last } = monthBounds(today);
  return { canPrev: monthIndex(selected) > monthIndex(first), canNext: monthIndex(selected) < monthIndex(last) };
}

/** Mes anterior o siguiente dentro del rango navegable; fuera de él se queda en el mismo mes. */
export function stepMonth(selected: MonthRef, delta: -1 | 1, today: string): MonthRef {
  const next = shiftMonth(selected.year, selected.month, delta);
  const clamped = clampMonth(next, today);
  return clamped;
}

/** Rango a pedir del mes: del día 1 al último día sin pasar de hoy. `null` solo para un mes futuro (no navegable). */
export function attendanceRangeOf(selected: MonthRef, today: string): { from: string; to: string } | null {
  return monthRange(selected.year, selected.month, today);
}

export type AttendanceFilter = 'all' | 'present' | 'late' | 'absent' | 'justified';

export const ATTENDANCE_FILTER_OPTIONS: ReadonlyArray<{ value: AttendanceFilter; label: string }> = [
  { value: 'all', label: 'Todas las marcaciones' },
  { value: 'present', label: 'Presentes' },
  { value: 'late', label: 'Tardanzas' },
  { value: 'absent', label: 'Inasistencias' },
  { value: 'justified', label: 'Justificadas' },
];

/** Presentes = PRESENTE; Tardanzas = TARDANZA; Inasistencias = INASISTENCIA; Justificadas = `justified` (cualquier estado). */
export function matchesFilter(record: StudentAttendanceRecord, filter: AttendanceFilter): boolean {
  switch (filter) {
    case 'present': return record.status === 'PRESENTE';
    case 'late': return record.status === 'TARDANZA';
    case 'absent': return record.status === 'INASISTENCIA';
    case 'justified': return record.justified === true;
    default: return true;
  }
}

export function filterRecords(records: StudentAttendanceRecord[], filter: AttendanceFilter): StudentAttendanceRecord[] {
  return records.filter(r => matchesFilter(r, filter));
}

export interface AttendanceSummary {
  total: number;
  present: number;
  late: number;
  /** Inasistencias del mes (`summary.absent`). */
  absent: number;
  /** INASISTENCIA con justificación aprobada. */
  justifiedAbsences: number;
}

/** Totales del mes con los conteos del backend; las faltas justificadas se cuentan sobre las filas. Sin respuesta (cargando o con error) devuelve `null`: nunca ceros inventados. */
export function summarize(attendance: StudentAttendanceResponse | null): AttendanceSummary | null {
  if (!attendance) return null;
  const { summary, records } = attendance;
  return {
    total: summary.total, present: summary.present, late: summary.late, absent: summary.absent,
    justifiedAbsences: records.filter(r => r.status === 'INASISTENCIA' && r.justified).length,
  };
}

/** «{n} sesión» / «{n} sesiones». */
export const sessionsLabel = (n: number): string => `${n} ${n === 1 ? 'sesión' : 'sesiones'}`;

/** «{present} de {total} sesiones». Sin porcentaje. */
export const presentOfTotalLabel = (summary: AttendanceSummary): string => `${summary.present} de ${summary.total} sesiones`;

export type StudentDayKind = 'fin_semana' | 'futuro' | 'sin_registro' | 'presente' | 'tardanza' | 'inasistencia' | 'justificada';

const KIND_LABEL: Record<'presente' | 'tardanza' | 'inasistencia' | 'justificada', string> = {
  presente: 'Presente', tardanza: 'Tardanza', inasistencia: 'Inasistencia', justificada: 'Justificada',
};
const JUSTIFICATION_LABEL = {
  PENDIENTE: 'Justificación pendiente',
  OBSERVADA: 'Justificación observada',
  APROBADA: 'Justificación aprobada',
  RECHAZADA: 'Justificación rechazada',
} as const;
/**
 * DECISION(#173): más alto = peor estado del día. Una sesión ya justificada no debe marcar el día como alerta frente a
 * una tardanza sin justificar, por eso `justificada` pesa menos que `tardanza`.
 */
const SEVERITY: Record<'presente' | 'justificada' | 'tardanza' | 'inasistencia', number> = { presente: 0, justificada: 1, tardanza: 2, inasistencia: 3 };

type SessionKind = keyof typeof SEVERITY;
function sessionKind(record: StudentAttendanceRecord): SessionKind {
  if (record.status === 'PRESENTE') return 'presente';
  if (record.justified) return 'justificada';
  return record.status === 'TARDANZA' ? 'tardanza' : 'inasistencia';
}

export interface StudentSession {
  courseName: string;
  /** «08:00–09:30». */
  horario: string;
  /** «Presente», «Tardanza» o «Inasistencia». */
  estadoLabel: string;
  /** «Justificada» o el estado de la solicitud en texto; `null` si no hay nada que decir. */
  justificacionLabel: string | null;
}

export interface StudentDayCell {
  /** Día del mes (1 a 31). */
  day: number;
  kind: StudentDayKind;
  /** «miércoles, 25 de noviembre: Inasistencia, 2 sesiones» más el detalle de cada sesión; es el `aria-label`. */
  label: string;
  sessions: StudentSession[];
}

/** Semana de lunes a domingo; `null` es un hueco fuera del mes. */
export type StudentWeek = Array<StudentDayCell | null>;

const STATUS_LABEL: Record<StudentAttendanceRecord['status'], string> = { PRESENTE: 'Presente', TARDANZA: 'Tardanza', INASISTENCIA: 'Inasistencia' };

function toSession(record: StudentAttendanceRecord): StudentSession {
  let justificacionLabel: string | null = null;
  if (record.status !== 'PRESENTE') {
    if (record.justified) justificacionLabel = 'Justificada';
    else if (record.justification) justificacionLabel = JUSTIFICATION_LABEL[record.justification.status];
  }
  return {
    courseName: record.courseName,
    horario: `${record.startTime.slice(0, 5)}–${record.endTime.slice(0, 5)}`,
    estadoLabel: STATUS_LABEL[record.status],
    justificacionLabel,
  };
}

/** «Matemática 08:00–09:30, Inasistencia, Justificada». */
export function sessionDetail(session: StudentSession): string {
  return [`${session.courseName} ${session.horario}`, session.estadoLabel, session.justificacionLabel].filter(Boolean).join(', ');
}

const pad = (n: number): string => String(n).padStart(2, '0');
const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Semanas del mes de lunes a domingo, con huecos `null` al inicio y al final. Un día con sesiones toma el estado de su
 * peor sesión (inasistencia, tardanza, justificada, presente), incluso en fin de semana; sin sesiones es fin de semana,
 * futuro (después de `today`) o sin registro. Los textos no incluyen acciones del apoderado.
 */
export function buildStudentMonth(records: StudentAttendanceRecord[], year: number, month: number, today: string): StudentWeek[] {
  const byDay = new Map<string, StudentAttendanceRecord[]>();
  for (const record of records) {
    const list = byDay.get(record.date) ?? [];
    list.push(record);
    byDay.set(record.date, list);
  }
  const cells: StudentWeek = Array.from({ length: (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7 }, () => null);
  for (let day = 1; day <= daysInMonth(year, month); day++) {
    const date = `${year}-${pad(month)}-${pad(day)}`;
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const ofDay = (byDay.get(date) ?? [])
      .slice()
      .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.courseName.localeCompare(b.courseName, 'es'));
    const fecha = formatLimaDay(date);
    if (ofDay.length > 0) {
      const sessions = ofDay.map(toSession);
      const kind = ofDay.map(sessionKind).reduce((worst, k) => (SEVERITY[k] > SEVERITY[worst] ? k : worst));
      const label = `${fecha}: ${KIND_LABEL[kind]}, ${sessionsLabel(ofDay.length)}. ${sessions.map(sessionDetail).join('; ')}`;
      cells.push({ day, kind, label, sessions });
      continue;
    }
    const kind: StudentDayKind = weekday >= 5 ? 'fin_semana' : date > today ? 'futuro' : 'sin_registro';
    const text = kind === 'fin_semana' ? 'fin de semana' : kind === 'futuro' ? 'aún no ocurre' : 'sin sesiones registradas';
    cells.push({ day, kind, label: `${fecha}: ${text}`, sessions: [] });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: StudentWeek[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
