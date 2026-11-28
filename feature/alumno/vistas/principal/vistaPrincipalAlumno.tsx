'use client';

import React from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine, ReferenceArea } from 'recharts';
import Link from 'next/link';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { AlumnoFilterBar } from '@/components/alumno/AlumnoFilterBar';
import { useStudentProfile } from '@/components/alumno/StudentProfileContext';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { CardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Award, CalendarCheck, BookOpen, Clock, ArrowRight } from 'lucide-react';
import { attendanceKpi, classKpi, coursesKpi, PASSING_GRADE, reportKpi, type CourseGradePoint, type HomeKpi } from '@/adapters/studentHomeAdapter';
import { formatReportGrade } from '@/services/padres/guardianReportService';
import { useStudentHome } from '@/hooks/useStudentHome';
import type { CardState } from '@/hooks/useStudentCard';
import { KpiCard } from './component/kpiCard';

const SUBTITLE = 'text-[11px] font-medium text-muted';

/** Contenido de un indicador según el estado de su consulta: esqueleto, error con «Reintentar» o los datos. */
function kpiOf<T>(state: CardState<T>, retry: () => void, build: (data: T) => HomeKpi): { value: React.ReactNode; subtitle: React.ReactNode } {
  if (state.status === 'loading') return { value: <Skeleton className="h-7 w-28" />, subtitle: <Skeleton className="h-3 w-36" /> };
  if (state.status === 'error') {
    return {
      value: 'Sin dato',
      subtitle: (
        <span role="alert" className={SUBTITLE}>
          {state.message}{' '}
          <button type="button" onClick={retry} className="font-bold text-accent hover:underline">Reintentar</button>
        </span>
      ),
    };
  }
  const kpi = build(state.data);
  return { value: kpi.value, subtitle: kpi.subtitle ? <span className={SUBTITLE}>{kpi.subtitle}</span> : null };
}

const HomeSkeleton = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </div>
    <TableSkeleton rows={5} />
  </div>
);

const panelError = (message: string, retry: () => void) => (
  <ErrorState title="No pudimos cargar esta sección" message={message} onRetry={retry} className="my-0 p-4! sm:p-4!" />
);

function GradesChart({ points }: { points: CourseGradePoint[] }) {
  return (
    <div className="h-[250px] mt-4">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="curso" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted)', fontWeight: 600 }} dy={10} />
          <YAxis domain={[0, 20]} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted)', fontWeight: 600 }} dx={-10} />
          <Tooltip
            cursor={{ stroke: 'var(--color-neutral)', strokeWidth: 2 }}
            content={({ active, payload }) => {
              if (active && payload && payload.length) {
                const data = payload[0].payload as CourseGradePoint;
                return (
                  <div className="bg-ink text-white text-xs p-3 rounded-lg shadow-lg border border-gray-700">
                    <p className="font-bold mb-1">{data.curso}</p>
                    <p className="text-gray-300">Nota: <span className={data.aprobado ? 'text-emerald-400 font-black' : 'text-rose-200 font-black'}>{formatReportGrade(data.nota)}</span></p>
                    <p className="text-gray-300">Estado: <span className={data.aprobado ? 'text-emerald-400 font-bold' : 'text-rose-200 font-bold'}>{data.aprobado ? 'Aprobado' : 'Desaprobado'}</span></p>
                  </div>
                );
              }
              return null;
            }}
          />
          <ReferenceArea y1={0} y2={PASSING_GRADE} fill="var(--color-accent-soft)" fillOpacity={0.5} />
          <ReferenceLine y={PASSING_GRADE} stroke="var(--color-accent)" strokeDasharray="3 3" label={{ position: 'insideTopLeft', value: `Mínimo: ${PASSING_GRADE}`, fill: 'var(--color-accent)', fontSize: 10, fontWeight: 'bold' }} />
          <Line type="monotone" dataKey="nota" stroke="var(--color-ink)" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-white)' }} activeDot={{ r: 6 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** `clock` es el reloj inyectable de las pruebas; en producción se usa la hora real. */
interface StudentViewProps { clock?: () => Date }

function HomeContent({ clock }: StudentViewProps) {
  const { student, view } = useStudentProfile();
  const home = useStudentHome(student, { clock });
  const { reload } = home;

  const reportKpiState = kpiOf(home.reports, reload.reports, ({ latest }) => reportKpi(latest));
  const attendanceKpiState = kpiOf(home.attendance, reload.attendance, attendanceKpi);
  const classKpiState = kpiOf(home.schedule, reload.schedule, ({ outlook }) => classKpi(outlook));
  const coursesKpiState = kpiOf(home.courses, reload.courses, coursesKpi);

  const periodName = student?.academicPeriodName ?? 'Sin dato';

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <AlumnoHeader
        title="Resumen Académico"
        subtitle={`Bienvenido a tu ciclo escolar · ${view.sectionLabel}`}
        actionRight={
          <div className="bg-ink text-white px-4 py-2 rounded-xl flex items-center justify-center font-bold shadow-sm">
            {periodName}
          </div>
        }
      />

      {/* Filter / Context Bar */}
      <AlumnoFilterBar
        filters={[
          { label: 'Estudiante', value: view.fullName },
          { label: 'Año Académico', value: periodName },
        ]}
        badgeText="Matrícula activa"
        badgeVariant="success"
      />

      {/* 4 KPIs Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Última libreta publicada"
          {...reportKpiState}
          icon={Award}
          iconBgColor="bg-accent-soft"
          iconColor="text-accent"
          valueColor="text-accent"
        />
        <KpiCard
          title="Asistencia del mes"
          {...attendanceKpiState}
          icon={CalendarCheck}
          iconBgColor="bg-emerald-50"
          iconColor="text-success-ink"
        />
        <KpiCard
          title="Clase actual o siguiente"
          {...classKpiState}
          icon={Clock}
          iconBgColor="bg-amber-50"
          iconColor="text-warning-ink"
        />
        <KpiCard
          title="Cursos Inscritos"
          {...coursesKpiState}
          icon={BookOpen}
          iconBgColor="bg-blue-50"
          iconColor="text-blue-600"
        />
      </div>

      {/* Main Content Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Grades chart (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-ink">
                Estado General de Asignaturas
              </h3>
              <p className="text-[11px] text-muted font-medium mt-0.5">
                {home.reports.status === 'ready' && home.reports.data.latest
                  ? `Notas de ${home.reports.data.latest.name} · ${home.reports.data.latest.academicPeriodName}`
                  : `Cursos matriculados en ${view.sectionLabel}`}
              </p>
            </div>
            <Link
              href="/alumno/calificaciones"
              className="text-xs font-bold text-accent hover:underline flex items-center gap-1"
            >
              Ver detalle <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {home.reports.status === 'loading' && <Skeleton className="h-[250px] w-full mt-4" />}
          {home.reports.status === 'error' && panelError(home.reports.message, reload.reports)}
          {home.reports.status === 'ready' && !home.reports.data.latest && (
            <p className="text-sm text-muted text-center py-16">Sin libretas publicadas</p>
          )}
          {home.reports.status === 'ready' && home.reports.data.latest && home.reports.data.points.length === 0 && (
            <p className="text-sm text-muted text-center py-16">Tu libreta aún no tiene notas por curso.</p>
          )}
          {home.reports.status === 'ready' && home.reports.data.points.length > 0 && <GradesChart points={home.reports.data.points} />}
        </div>

        {/* Right Column: remaining classes today (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">
              Clases de hoy
            </h3>
            <span className="text-[11px] text-muted">Hoy</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {home.schedule.status === 'loading' && <Skeleton className="h-16 w-full" />}
            {home.schedule.status === 'error' && panelError(home.schedule.message, reload.schedule)}
            {home.schedule.status === 'ready' && home.schedule.data.empty && (
              <p className="text-xs text-muted text-center py-4">Tu sección aún no tiene horario publicado</p>
            )}
            {home.schedule.status === 'ready' && !home.schedule.data.empty && home.schedule.data.outlook.remainingToday.length === 0 && (
              <p className="text-xs text-muted text-center py-4">No hay más clases hoy</p>
            )}
            {home.schedule.status === 'ready' && home.schedule.data.outlook.remainingToday.map((item) => (
              <div
                key={item.key}
                className={`p-3 rounded-lg border transition-all ${
                  item.current
                    ? 'bg-accent-soft border-rose-200'
                    : 'bg-slate-50/70 border-line'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-[10px] font-extrabold uppercase tracking-wide flex items-center gap-1 ${
                      item.current ? 'text-accent' : 'text-ink'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {item.timeLabel}
                  </span>
                  {item.current && (
                    <Badge variant="accent" size="sm">
                      En curso
                    </Badge>
                  )}
                </div>
                <h4 className="text-[12px] font-bold text-ink leading-snug">
                  {item.courseName}
                </h4>
                <p className="text-[11px] text-muted mt-0.5">
                  {item.teacherLabel}{item.classroom ? ` · ${item.classroom}` : ''}
                </p>
              </div>
            ))}
          </div>

          <Link
            href="/alumno/horario"
            className="w-full mt-2 py-2 px-3 text-center text-xs font-bold text-accent bg-accent-soft/50 hover:bg-accent-soft rounded-lg transition-colors"
          >
            Ver horario y calendario completo
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function VistaPrincipalAlumno({ clock }: StudentViewProps = {}) {
  return (
    <StudentProfileGate loading={<HomeSkeleton />}>
      <HomeContent clock={clock} />
    </StudentProfileGate>
  );
}
