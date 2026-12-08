'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Download, FileText, ArrowLeft, Loader2, AlertCircle, Search } from 'lucide-react';
import {
  MATERIAL_FORMAT_FILTERS, NO_MATERIAL_FILTER, filterMaterials, groupByMonth, isFiltering,
  type MaterialFilter, type MaterialFormatFilter, type MaterialRow,
} from '@/adapters/studentMaterialsAdapter';
import { useStudentCourseMaterials, useStudentMaterialDownload } from '@/hooks/useStudentMaterials';

interface VistaDetalleMaterialesProps {
  /** Id del curso de la sección tomado de la ruta; null si no es un entero positivo. */
  sectionCourseId: number | null;
}

const BACK_LINK = 'p-1 -ml-1 text-muted hover:text-ink hover:bg-canvas rounded-md transition-colors';

function MaterialItem({ row, busyKey, onDownload }: { row: MaterialRow; busyKey: number | null; onDownload: (key: number) => void }) {
  const isDownloading = busyKey === row.key;
  return (
    <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-line hover:border-muted/40 hover:shadow-sm transition-all bg-white">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-accent-soft flex items-center justify-center text-accent shrink-0">
          <FileText className="w-4.5 h-4.5" aria-hidden="true" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-bold text-ink break-words">{row.title}</span>
          {row.description && <span className="text-[11px] text-muted mt-0.5 whitespace-pre-line break-words">{row.description}</span>}
          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[10px] text-muted font-medium">
            {row.publishedIso ? <time dateTime={row.publishedIso}>{row.publishedLabel}</time> : <span>{row.publishedLabel}</span>}
            <span className="w-1 h-1 rounded-full bg-line" />
            <span>{row.formatLabel} · {row.sizeLabel}</span>
            <span className="w-1 h-1 rounded-full bg-line" />
            <span>{row.author}</span>
          </div>
          <span className="text-[10px] text-muted mt-0.5 break-all">{row.fileName}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onDownload(row.key)}
        disabled={busyKey !== null}
        aria-busy={isDownloading}
        className="flex items-center justify-center w-8 h-8 rounded-full bg-canvas text-ink hover:bg-ink hover:text-white transition-colors border border-line disabled:opacity-60 cursor-pointer shrink-0"
        title={`Descargar archivo: ${row.title}`}
        aria-label={`Descargar archivo ${row.title}`}
      >
        {isDownloading ? <Loader2 className="w-4 h-4 animate-spin text-accent" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

function DetailContent({ sectionCourseId }: VistaDetalleMaterialesProps) {
  const router = useRouter();
  const { state, reload, reloadMaterials } = useStudentCourseMaterials(sectionCourseId);
  const { busyKey, message, download } = useStudentMaterialDownload(sectionCourseId, reloadMaterials);
  const [filter, setFilter] = useState<MaterialFilter>(NO_MATERIAL_FILTER);

  if (state.status === 'loading') {
    return <div className="space-y-6"><TableSkeleton rows={5} /></div>;
  }
  if (state.status === 'error') {
    return <ErrorState title="No pudimos cargar tus materiales" message={state.message} onRetry={reload} />;
  }

  const ready = state.status === 'ready' ? state : null;
  const visible = ready ? filterMaterials(ready.rows, filter) : [];
  const groups = groupByMonth(visible);

  return (
    <div className="flex flex-col gap-6">
      <AlumnoHeader
        eyebrow="Materiales y Guías de Estudio"
        title={
          <div className="flex items-center gap-2">
            <Link href="/alumno/materiales" className={BACK_LINK} title="Volver a los cursos" aria-label="Volver a los cursos">
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </Link>
            <span>{ready ? ready.course.name : 'Curso no encontrado'}</span>
          </div>
        }
        subtitle={
          ready
            ? `${ready.course.teacherLabel} · Materiales pedagógicos organizados por mes de publicación`
            : 'Materiales organizados por mes de publicación'
        }
      />

      <div className="bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-6">
        {message && (
          <div role="alert" className="flex items-center gap-2.5 p-3 rounded-lg text-xs font-semibold border bg-accent-soft border-accent/30 text-accent">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        )}

        {!ready ? (
          <EmptyState
            title="Curso no encontrado"
            description="No se encontró ningún curso asignado con ese identificador en tu matrícula."
            actionText="Volver a mis cursos"
            onAction={() => { router.push('/alumno/materiales'); }}
          />
        ) : ready.rows.length === 0 ? (
          <EmptyState
            title="No hay materiales disponibles"
            description={`El docente aún no ha publicado materiales ni archivos para ${ready.course.name}.`}
          />
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-3">
              <label className="relative flex-1">
                <span className="sr-only">Buscar por título</span>
                <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={filter.query}
                  onChange={e => setFilter(f => ({ ...f, query: e.target.value }))}
                  placeholder="Buscar por título"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-line bg-white text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
                />
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-muted">
                <span>Formato</span>
                <select
                  value={filter.format}
                  onChange={e => setFilter(f => ({ ...f, format: e.target.value as MaterialFormatFilter }))}
                  className="py-2 px-2.5 text-xs rounded-lg border border-line bg-white text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {MATERIAL_FORMAT_FILTERS.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>

            {groups.length === 0 ? (
              <EmptyState
                title="Sin resultados"
                description="Ningún material coincide con los filtros elegidos."
                actionText="Limpiar filtros"
                onAction={() => setFilter(NO_MATERIAL_FILTER)}
              />
            ) : (
              <div className="flex flex-col gap-6">
                {groups.map(group => (
                  <div key={group.monthKey} className="flex flex-col gap-3">
                    <h3 className="text-[12px] font-bold text-ink bg-canvas px-3 py-1.5 rounded-lg border border-line uppercase tracking-wider inline-flex w-max">
                      {group.monthLabel}
                    </h3>
                    <div className="flex flex-col gap-3">
                      {group.rows.map(row => <MaterialItem key={row.key} row={row} busyKey={busyKey} onDownload={download} />)}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {isFiltering(filter) && groups.length > 0 && (
              <button type="button" onClick={() => setFilter(NO_MATERIAL_FILTER)} className="self-start text-xs font-semibold text-accent hover:underline cursor-pointer">
                Limpiar filtros
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function VistaDetalleMateriales({ sectionCourseId }: VistaDetalleMaterialesProps) {
  return (
    <StudentProfileGate loading={<div className="space-y-6"><TableSkeleton rows={5} /></div>}>
      <DetailContent sectionCourseId={sectionCourseId} />
    </StudentProfileGate>
  );
}
