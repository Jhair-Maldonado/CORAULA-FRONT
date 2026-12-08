import React from 'react';
import VistaDetalleMateriales from '@/../feature/alumno/vistas/materiales/vistaDetalleMateriales';

interface PageProps {
  params: Promise<{
    id: string;
  }>;
}

/** El segmento es el id del curso de la sección (sectionCourseId): entero positivo; otro valor muestra «Curso no encontrado» sin pedir materiales. */
export default async function MaterialesDetallePage({ params }: PageProps) {
  const resolvedParams = await params;
  const parsed = /^[1-9]\d{0,15}$/.test(resolvedParams.id) ? Number(resolvedParams.id) : NaN;
  const sectionCourseId = Number.isSafeInteger(parsed) ? parsed : null;
  return (
    <main className="animate-in fade-in flex-1">
      <VistaDetalleMateriales sectionCourseId={sectionCourseId} />
    </main>
  );
}
