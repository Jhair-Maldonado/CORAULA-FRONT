import React from 'react';
import Link from 'next/link';
import { BookOpen, FolderOpen } from 'lucide-react';
import { fileCountLabel, type CourseCard } from '@/adapters/studentMaterialsAdapter';

export interface CardCursoProps {
  course: CourseCard;
  /** Archivos publicados; null o undefined (pendiente o fallido) = sin insignia. */
  count?: number | null;
}

export function CardCurso({ course, count }: CardCursoProps) {
  const targetHref = `/alumno/materiales/${course.sectionCourseId}`;
  const hasFiles = typeof count === 'number' && count > 0;
  const countLabel = fileCountLabel(count);

  return (
    <Link
      href={targetHref}
      className="flex flex-col text-left p-4 rounded-xl border border-line hover:border-accent hover:shadow-md transition-all bg-white group cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="flex items-start justify-between w-full mb-3">
        <div className="w-10 h-10 rounded-full bg-canvas flex items-center justify-center text-ink group-hover:bg-accent group-hover:text-white transition-colors">
          {hasFiles ? (
            <FolderOpen className="w-5 h-5 text-current" />
          ) : (
            <BookOpen className="w-5 h-5 text-current" />
          )}
        </div>
        {countLabel && (
          <span
            className={`text-[10px] font-bold px-2 py-1 rounded-full ${
              hasFiles
                ? 'bg-accent-soft text-accent border border-accent/20'
                : 'bg-canvas text-muted'
            }`}
          >
            {countLabel}
          </span>
        )}
      </div>
      <h4 className="text-sm font-black text-ink mb-1 group-hover:text-accent transition-colors line-clamp-1">
        {course.name}
      </h4>
      <div className="flex flex-col gap-0.5 mt-auto">
        <span className="text-[11px] text-muted font-medium truncate">
          {course.teacherLabel}
        </span>
      </div>
    </Link>
  );
}
