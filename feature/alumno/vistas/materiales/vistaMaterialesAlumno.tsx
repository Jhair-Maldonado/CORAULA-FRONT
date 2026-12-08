'use client';

import React from 'react';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { StudentProfileGate } from '@/components/alumno/StudentProfileGate';
import { TableSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { useStudentMaterialCourses } from '@/hooks/useStudentMaterials';
import { CardCurso } from './component/cardCurso';

function CoursesContent() {
  const { state, counts, reload } = useStudentMaterialCourses();

  if (state.status === 'loading') {
    return (
      <div className="space-y-6">
        <TableSkeleton rows={5} />
      </div>
    );
  }

  if (state.status === 'error') {
    return <ErrorState title="No pudimos cargar tus materiales" message={state.message} onRetry={reload} />;
  }

  const courses = state.data;

  return (
    <div className="flex flex-col gap-6">
      <AlumnoHeader
        eyebrow="Recursos Académicos"
        title="Materiales y Guías de Estudio"
        subtitle="Descarga de separatas, lecturas y presentaciones oficiales"
      />

      <div className="bg-white rounded-xl border border-line p-5 sm:p-6 shadow-xs flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-ink">
              Asignaturas Asignadas
            </h3>
            <p className="text-[11px] text-muted font-medium mt-0.5">
              Selecciona un curso para ver sus materiales organizados por mes de publicación
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 bg-canvas text-ink rounded-full border border-line">
            {courses.length} {courses.length === 1 ? 'curso' : 'cursos'}
          </span>
        </div>

        {courses.length === 0 ? (
          <EmptyState
            title="No tienes cursos asignados"
            description="Aún no se han asignado cursos para tu matrícula en el periodo actual."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {courses.map(course => (
              <CardCurso key={course.sectionCourseId} course={course} count={counts[course.sectionCourseId]} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VistaMaterialesAlumno() {
  return (
    <StudentProfileGate loading={<div className="space-y-6"><TableSkeleton rows={5} /></div>}>
      <CoursesContent />
    </StudentProfileGate>
  );
}
