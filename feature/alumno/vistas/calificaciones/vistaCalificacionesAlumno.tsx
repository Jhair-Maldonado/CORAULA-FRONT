'use client';

import React, { useState } from 'react';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { AlumnoFilterBar } from '@/components/alumno/AlumnoFilterBar';
import { useStudentProfile } from '@/components/alumno/StudentProfileContext';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { CalificacionesTable } from './calificacionesTable';
import { LibretaResumenCard } from './libretaResumenCard';
import { CardSkeleton, TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { NO_PUBLISHED_REPORTS } from '@/adapters/studentHomeAdapter';
import { ALL_COURSES, areaRows, courseFilterOptions, courseRows, publishedBadge } from '@/adapters/studentReportAdapter';
import { useStudentReports } from '@/hooks/useStudentReports';

const ReportSkeleton = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8">
        <TableSkeleton rows={5} />
      </div>
      <div className="lg:col-span-4">
        <CardSkeleton />
      </div>
    </div>
  </div>
);

function ReportsContent() {
  const { student } = useStudentProfile();
  const reports = useStudentReports(student);
  const [course, setCourse] = useState(ALL_COURSES);
  const { list, report, options, selected } = reports;

  if (list.status === 'loading') return <ReportSkeleton />;
  if (list.status === 'error') {
    return <ErrorState title="No pudimos cargar tus calificaciones" message={list.message} onRetry={reports.reloadList} />;
  }

  const header = (
    <AlumnoHeader
      eyebrow="EQUIPO ACADÉMICO"
      title="Registro de calificaciones del alumno"
      subtitle="Consulta tus resultados publicados por bimestre"
    />
  );
  const notice = reports.notice && (
    <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{reports.notice}</p>
  );

  if (options.length === 0 || selected === null) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {notice}
        <EmptyState
          title={NO_PUBLISHED_REPORTS}
          description="Cuando se publique la libreta de un bimestre, podrás consultar tus notas y descargarla aquí."
        />
      </div>
    );
  }

  const data = report.status === 'ready' ? report.data : null;
  const courseOptions = courseFilterOptions(data);
  const activeCourse = courseOptions.includes(course) ? course : ALL_COURSES;
  const selectedLabel = options.find(o => o.bimesterId === selected)?.label ?? '';
  const rows = data ? courseRows(data, activeCourse) : [];

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      {header}
      {notice}

      {/* Filter Bar */}
      <AlumnoFilterBar
        filters={[
          {
            label: 'Bimestre publicado',
            value: selectedLabel,
            options: options.map(o => o.label),
            onChange: (label: string) => {
              const next = options.find(o => o.label === label);
              if (next) reports.select(next.bimesterId);
            }
          },
          {
            label: 'Curso',
            value: activeCourse,
            options: courseOptions,
            onChange: setCourse
          }
        ]}
        badgeText={data ? publishedBadge(data) : 'Libreta publicada'}
        badgeVariant="accent"
      />

      {report.status === 'loading' && <ReportSkeleton />}
      {report.status === 'error' && (
        <ErrorState title="No pudimos cargar tu libreta" message={report.message} onRetry={reports.reloadReport} />
      )}

      {/* Content Columns: Table Left + Resumen Right */}
      {data && data.courses.length === 0 && (
        <EmptyState
          title="Esta libreta no tiene cursos"
          description="Selecciona otro bimestre para consultar tus notas registradas."
        />
      )}
      {data && data.courses.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Table Card (8 cols) */}
          <div className="lg:col-span-8">
            <CalificacionesTable rows={rows} bimestre={data.bimester.name} />
          </div>

          {/* Right Card: Resumen y PDF (4 cols) */}
          <div className="lg:col-span-4">
            <LibretaResumenCard
              periodo={data.period.name}
              bimestre={data.bimester.name}
              publicada={publishedBadge(data)}
              areas={areaRows(data)}
              downloading={reports.downloading}
              downloadError={reports.downloadError}
              onDownload={() => { void reports.download(data); }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function VistaCalificacionesAlumno() {
  // DECISION(#174): se mantiene la puerta de matrícula; consultar el historial sin matrícula activa queda para un issue de seguimiento (ALUMNO-HISTORIAL-SIN-MATRICULA, por publicar).
  return (
    <StudentProfileGate loading={<ReportSkeleton />}>
      <ReportsContent />
    </StudentProfileGate>
  );
}
