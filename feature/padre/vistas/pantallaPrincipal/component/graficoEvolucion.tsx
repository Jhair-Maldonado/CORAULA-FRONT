'use client';

import React from 'react';
import Link from 'next/link';
import { Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AVERAGE_CAPTION, buildChartPoints, formatAverage, hasTrendLine, type ChartPoint, type ReportEntry,
} from '@/adapters/guardianHomeAdapter';
import type { PublishedReportsState } from '@/hooks/useGuardianPublishedReports';
import { AvisoLibretasFallidas } from './avisoLibretasFallidas';
import { BloqueCarga, BloqueError, BloqueVacio, ENLACE_PANEL } from './bloquesEstado';

// Colores del tema (src/app/globals.css): el gráfico los toma de las variables CSS, no de valores propios.
const ACCENT = 'var(--accent)';
const ACCENT_SOFT = 'var(--accent-soft)';
const LINE = 'var(--line)';
const MUTED = 'var(--muted)';
const WHITE = 'var(--white)';
/** Nota menor que 11 = en riesgo (la misma regla del backend). */
const PASSING_GRADE = 11;

interface TooltipProps { active?: boolean; payload?: { payload?: ChartPoint }[] }

function PuntoTooltip({ active, payload }: TooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 shadow-md">
      <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{point.label}</p>
      <p className="text-[11px] font-black text-ink">{formatAverage(point.average)} / 20</p>
      {point.average < PASSING_GRADE && <p className="mt-0.5 text-[9px] text-muted">En riesgo (menor que 11)</p>}
    </div>
  );
}

/** Área con un punto por bimestre; con un solo punto no se dibuja la línea de tendencia. */
export function GraficoPromedios({ points }: { points: ChartPoint[] }) {
  const trend = hasTrendLine(points);
  return (
    <>
      <div className="mt-4 h-40 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="colorPromedioPadre" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={ACCENT} stopOpacity={0.3} />
                <stop offset="95%" stopColor={ACCENT} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
            <XAxis dataKey="shortLabel" axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: MUTED, fontWeight: 600 }} dy={10} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: MUTED, fontWeight: 600 }} domain={[0, 20]} />
            <Tooltip content={<PuntoTooltip />} cursor={{ stroke: LINE, strokeWidth: 1 }} />
            <ReferenceArea y1={0} y2={PASSING_GRADE} fill={ACCENT_SOFT} fillOpacity={0.5} />
            <ReferenceLine
              y={PASSING_GRADE} stroke={ACCENT} strokeDasharray="4 4" strokeWidth={1.5}
              label={{ value: 'En riesgo', position: 'insideTopLeft', fontSize: 9, fill: ACCENT, fontWeight: 800 }}
            />
            <Area
              type="monotone" dataKey="average" stroke={ACCENT} strokeWidth={trend ? 3 : 0} fill="url(#colorPromedioPadre)" fillOpacity={trend ? 1 : 0}
              dot={{ r: 4, fill: ACCENT, strokeWidth: 0 }} activeDot={{ r: 6, fill: ACCENT, strokeWidth: 2, stroke: WHITE }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only" aria-label="Valores del gráfico">
        {points.map(point => <li key={point.key}>{point.label}: {formatAverage(point.average)} sobre 20</li>)}
      </ul>
    </>
  );
}

/** Tarjeta «Evolución por bimestre»: carga, error de la lista, vacío con enlace a la libreta, aviso de libretas fallidas y gráfico. */
export function TarjetaEvolucion({ reports }: { reports: PublishedReportsState }) {
  const entries: ReportEntry[] = reports.entries;
  const points = buildChartPoints(entries);
  let body: React.ReactNode;
  if (reports.status === 'loading') {
    body = <BloqueCarga etiqueta="Cargando libretas" className="h-40" />;
  } else if (reports.status === 'error') {
    body = <BloqueError message={reports.error ?? ''} onRetry={reports.retryable ? reports.reload : undefined} />;
  } else if (reports.published.length === 0) {
    body = (
      <BloqueVacio titulo="Aún no hay libretas publicadas" detalle="Cuando el colegio publique una libreta, verás aquí su evolución.">
        <Link href="/padre/libreta" className={ENLACE_PANEL}>Ir a la libreta</Link>
      </BloqueVacio>
    );
  } else {
    body = (
      <>
        <AvisoLibretasFallidas entries={entries} onRetry={reports.retryReport} />
        {points.length === 0
          ? <BloqueVacio titulo="Sin notas para graficar" detalle="Las libretas cargadas aún no tienen notas de curso." />
          : <GraficoPromedios points={points} />}
      </>
    );
  }
  return (
    <section aria-label="Evolución por bimestre" className="flex-1 rounded-2xl border border-line bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-ink">Evolución por bimestre</h3>
        <span className="rounded-md bg-neutral px-2 py-1 text-[9px] font-bold text-muted">{AVERAGE_CAPTION}</span>
      </div>
      <div className="mt-3 space-y-3">{body}</div>
    </section>
  );
}
