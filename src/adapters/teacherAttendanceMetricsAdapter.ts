import type { TeacherAttendanceMetricsResponse } from '@/types/teacherAttendanceApi';

export const NO_READINGS = 'Sin lecturas del lector';
export const KPI_MET = 'Cumple KPI';
export const KPI_MISSED = 'Fuera de KPI';

/** Una métrica con su resultado frente a la meta. `met` nulo = sin dato: no se muestra chip. */
export interface MetricLine {
  label: string;
  value: string;
  met: boolean | null;
  /** «Cumple KPI», «Fuera de KPI» o null. */
  chip: typeof KPI_MET | typeof KPI_MISSED | null;
  /** Meta del backend, en palabras. */
  target: string;
}

/** Tarjeta de lecturas del lector lista para mostrar. */
export interface AttendanceMetricsView {
  empty: boolean;
  /** «12 lecturas · 1 fallida (8,3 %)»; «Sin lecturas del lector» si no hubo intentos. */
  readingsLabel: string;
  failures: MetricLine;
  latency: MetricLine;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** Coma decimal, como pide el diseño («8,3 %», «1,2 s»). Se arma a mano para no depender de la configuración regional del entorno. */
const decimal = (value: number) => value.toFixed(1).replace('.', ',');
const chipOf = (met: boolean | null): MetricLine['chip'] => (met === null ? null : met ? KPI_MET : KPI_MISSED);
const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/**
 * Porcentaje de fallos: un decimal («8,3 %»); con dos decimales cerca de la meta de 2 % (1,95 a 2,05) para que el redondeo
 * no contradiga el chip (1,96 % se ve «1,96 %», no «2,0 %»).
 */
export function percentLabel(value: number): string {
  return value >= 1.95 && value < 2.05 ? `${value.toFixed(2).replace('.', ',')} %` : `${decimal(value)} %`;
}

/**
 * Duración del p95: milisegundos enteros cerca de la meta de 2000 ms (1950 a 2050) y por debajo de 1 s («850 ms»); segundos con un
 * decimal en el resto («1,2 s»). La unidad se elige con el valor ya redondeado: 999,6 ms es «1,0 s», no «1000 ms».
 */
export function latencyLabel(ms: number): string {
  if (ms >= 1950 && ms < 2050) return `${Math.round(ms)} ms`;
  return Math.round(ms) >= 1000 ? `${decimal(ms / 1000)} s` : `${Math.round(ms)} ms`;
}

/**
 * Convierte las métricas del backend en datos de pantalla. Sin intentos (o con campos nulos) no inventa valores: muestra «Sin lecturas
 * del lector». Las metas (fallos < 2 %, p95 <= 2 s) las evalúa el backend; el cliente solo traduce `*TargetMet`.
 */
export function toAttendanceMetricsView(metrics: TeacherAttendanceMetricsResponse): AttendanceMetricsView {
  const attempts = isNumber(metrics.attempts) ? metrics.attempts : 0;
  const failures = isNumber(metrics.failures) ? metrics.failures : 0;
  const failureMet = flag(metrics.failureTargetMet);
  const latencyMet = flag(metrics.latencyTargetMet);
  const empty = attempts === 0;
  const percent = isNumber(metrics.failurePercent) ? ` (${percentLabel(metrics.failurePercent)})` : '';
  return {
    empty,
    readingsLabel: empty ? NO_READINGS : `${attempts} ${plural(attempts, 'lectura', 'lecturas')} · ${failures} ${plural(failures, 'fallida', 'fallidas')}${percent}`,
    failures: {
      label: 'Lecturas fallidas',
      value: empty || !isNumber(metrics.failurePercent) ? NO_READINGS : percentLabel(metrics.failurePercent),
      met: empty ? null : failureMet, chip: empty ? null : chipOf(failureMet), target: 'Meta: menos de 2 % de fallos',
    },
    latency: {
      label: 'Tiempo de respuesta',
      value: empty || !isNumber(metrics.latencyP95Ms) ? NO_READINGS : `p95 ${latencyLabel(metrics.latencyP95Ms)}`,
      met: empty ? null : latencyMet, chip: empty ? null : chipOf(latencyMet), target: 'Meta: p95 de 2 s o menos',
    },
  };
}
