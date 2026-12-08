'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowReloadHorizontalIcon, ChartHistogramIcon, CheckmarkBadge01Icon, Task01Icon } from 'hugeicons-react';
import {
  attendancePercentOrNull, canRetryMessage, formatAverage, latestGradeKpis, latestReportCard,
} from '@/adapters/guardianHomeAdapter';
import type { GuardianAttendanceRecentState } from '@/hooks/useGuardianAttendanceMonth';
import type { PublishedReportsState } from '@/hooks/useGuardianPublishedReports';
import type { RecentIncidentsState } from '@/hooks/useGuardianRecentIncidents';
import { EstadoHoyCard } from '../../justificacion/component/estadoHoyCard';
import { IncidenciaCard } from '../../incidencias/component/incidenciaCard';
import { BloqueCarga, BloqueError, BloqueVacio, ENLACE_PANEL } from './bloquesEstado';
import { TarjetaEvolucion } from './graficoEvolucion';

export interface TabResumenProps {
  reports: PublishedReportsState;
  attendance: GuardianAttendanceRecentState;
  incidents: RecentIncidentsState;
}

const KPI = 'flex items-center gap-3 rounded-2xl border border-line bg-neutral p-3 sm:p-4';
const KPI_ICON = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink shadow-sm';
const KPI_LABEL = 'mb-0.5 text-[9px] font-bold uppercase tracking-wider text-muted';

function KpiReintento({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-black text-ink">Sin dato</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-0.5 inline-flex items-center gap-1 text-[9px] font-bold text-accent underline">
          <ArrowReloadHorizontalIcon size={10} aria-hidden="true" /> Reintentar
        </button>
      )}
    </div>
  );
}

/** Promedio simple del último bimestre publicado (referencial). */
function KpiPromedio({ reports }: { reports: PublishedReportsState }) {
  const loading = reports.status === 'loading';
  const failed = reports.status === 'error';
  const kpis = latestGradeKpis(reports.entries);
  const retry = failed && reports.retryable ? reports.reload : undefined;
  return (
    <div className={KPI}>
        <div className={KPI_ICON}><ChartHistogramIcon size={16} aria-hidden="true" /></div>
        {loading ? <BloqueCarga etiqueta="Cargando promedio" className="h-8" /> : failed ? <KpiReintento onRetry={retry} /> : (
          <div className="min-w-0">
            <p className={KPI_LABEL}>Promedio</p>
            {kpis.status === 'ok' && kpis.average !== null ? (
              <p className="truncate text-xs font-black text-ink">{formatAverage(kpis.average)} <span className="text-[9px] font-semibold text-muted">/ 20</span></p>
            ) : (
              <p className="text-xs font-black text-ink">Sin dato</p>
            )}
            <p className="mt-0.5 text-[8px] font-bold text-muted">
              {kpis.status === 'none' ? 'Sin libretas publicadas' : kpis.bimestreLabel}
            </p>
          </div>
        )}
    </div>
  );
}

/** Cursos con nota menor que 11 en el último bimestre publicado. */
function KpiRiesgo({ reports }: { reports: PublishedReportsState }) {
  const loading = reports.status === 'loading';
  const failed = reports.status === 'error';
  const kpis = latestGradeKpis(reports.entries);
  const retry = failed && reports.retryable ? reports.reload : undefined;
  const riesgo = kpis.status === 'ok' && kpis.atRisk > 0;
  return (
      <div className={`relative ${KPI} ${riesgo ? 'border-accent/30 bg-accent-soft' : ''}`}>
        <div className={`${KPI_ICON} ${riesgo ? 'border-accent/30 text-accent' : ''}`}><Task01Icon size={16} aria-hidden="true" /></div>
        {loading ? <BloqueCarga etiqueta="Cargando cursos en riesgo" className="h-8" /> : failed ? <KpiReintento onRetry={retry} /> : (
          <div className="min-w-0">
            <p className={`${KPI_LABEL} ${riesgo ? 'text-accent' : ''}`}>Cursos en riesgo</p>
            <p className={`text-xs font-black ${riesgo ? 'text-accent' : 'text-ink'}`}>{kpis.status === 'ok' ? kpis.atRisk : 'Sin dato'}</p>
            {riesgo && <p className="mt-0.5 text-[8px] font-bold text-accent">Requiere atención</p>}
          </div>
        )}
      </div>
  );
}

/** Indicador de asistencia de los últimos 30 días (asistencias sobre sesiones registradas). */
function KpiAsistencia({ attendance }: { attendance: GuardianAttendanceRecentState }) {
  const percent = attendancePercentOrNull(attendance.summary);
  return (
    <div className={KPI}>
      <div className={KPI_ICON}><CheckmarkBadge01Icon size={16} aria-hidden="true" /></div>
      {attendance.loading ? <BloqueCarga etiqueta="Cargando asistencia" className="h-8" /> : attendance.error ? (
        // El reintento de la asistencia está en el bloque de estado de hoy: aquí solo «Sin dato», para no duplicarlo.
        <KpiReintento />
      ) : (
        <div className="min-w-0">
          <p className={KPI_LABEL}>Asistencia</p>
          <p className="text-xs font-black text-ink">{percent !== null ? `${percent}%` : 'Sin registros'}</p>
          <p className="mt-0.5 text-[8px] font-bold text-muted">Últimos 30 días</p>
        </div>
      )}
    </div>
  );
}

/** Tarjeta de la libreta más reciente: «Bimestre 3 publicado el 09/10/2026» o «Aún no hay libretas publicadas». */
function TarjetaLibreta({ reports }: { reports: PublishedReportsState }) {
  const card = latestReportCard(reports.published);
  let body: React.ReactNode;
  if (reports.status === 'loading' && reports.published.length === 0) body = <BloqueCarga etiqueta="Cargando libreta" className="h-12" />;
  else if (reports.status === 'error') body = <BloqueError compact message={reports.error ?? ''} onRetry={reports.retryable ? reports.reload : undefined} />;
  else if (!card) body = <p className="text-[11px] font-semibold text-muted">Aún no hay libretas publicadas</p>;
  else body = <p className="text-[11px] font-semibold text-ink">{card.label} publicado el {card.publishedOn}</p>;
  return (
    <section aria-label="Libreta" className="rounded-2xl border border-line bg-white p-4 shadow-sm">
      <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-ink">Libreta</h3>
      {body}
      <div className="mt-3"><Link href="/padre/libreta" className={ENLACE_PANEL}>Ver libreta</Link></div>
    </section>
  );
}

/** Últimas incidencias (hasta 3) de los últimos 30 días, con enlace al listado completo. */
function TarjetaIncidencias({ incidents, onOpen }: { incidents: RecentIncidentsState; onOpen: () => void }) {
  let body: React.ReactNode;
  if (incidents.loading) body = <BloqueCarga etiqueta="Cargando incidencias" className="h-24" />;
  else if (incidents.error) body = <BloqueError compact message={incidents.error} onRetry={canRetryMessage(incidents.error) ? incidents.reload : undefined} />;
  else if (incidents.items.length === 0) body = <BloqueVacio titulo="Sin incidencias" detalle="No hay incidencias en los últimos 30 días." />;
  else body = <ul className="space-y-3">{incidents.items.map(item => <IncidenciaCard key={item.id} incident={item} onSelect={onOpen} />)}</ul>;
  const total = incidents.total;
  return (
    <section aria-label="Incidencias recientes" className="rounded-2xl border border-line bg-white p-4 shadow-sm">
      <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-ink">Incidencias recientes</h3>
      {body}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {!incidents.loading && !incidents.error && total > 0
          ? <span className="text-[10px] font-semibold text-muted">{total} {total === 1 ? 'incidencia' : 'incidencias'} en los últimos 30 días</span>
          : <span />}
        <Link href="/padre/incidencias" className={ENLACE_PANEL}>Ver todas las incidencias</Link>
      </div>
    </section>
  );
}

/** Resumen general del hijo activo: estado de hoy, libreta, incidencias, indicadores y evolución por bimestre. */
export function TabResumen({ reports, attendance, incidents }: TabResumenProps) {
  const router = useRouter();
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      <div className="flex flex-col gap-4 lg:col-span-5">
        {attendance.error ? (
          // Con 403 no se ofrece reintento (EstadoHoyCard siempre lo ofrece), por eso el error se resuelve aquí.
          <BloqueError message={attendance.error} onRetry={canRetryMessage(attendance.error) ? attendance.reload : undefined} />
        ) : (
          <EstadoHoyCard
            status={attendance.today}
            loading={attendance.loading}
            error={null}
            onRetry={attendance.reload}
            onJustificar={() => router.push('/padre/justificacion')}
          />
        )}
        <TarjetaLibreta reports={reports} />
        <TarjetaIncidencias incidents={incidents} onOpen={() => router.push('/padre/incidencias')} />
        <div><Link href="/padre/asistencia" className={ENLACE_PANEL}>Ver asistencia completa</Link></div>
      </div>

      <div className="flex flex-col gap-6 lg:col-span-7">
        <div className="grid grid-cols-3 gap-4">
          <KpiPromedio reports={reports} />
          <KpiAsistencia attendance={attendance} />
          <KpiRiesgo reports={reports} />
        </div>
        <TarjetaEvolucion reports={reports} />
      </div>
    </div>
  );
}
