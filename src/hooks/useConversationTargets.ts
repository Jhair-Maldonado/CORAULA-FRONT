'use client';

import { useEffect, useState } from 'react';
import {
  toCourseOptions, toCourseStudentOptions, toStudentOptions, toTeacherOptions, type Option,
} from '@/adapters/messagingAdapter';
import { useCan } from '@/hooks/useCan';
import { guardianStudentsErrorMessage, getHijos } from '@/services/padres/padreService';
import { messagingErrorMessage, messagingService } from '@/services/messagingService';
import { teacherCoursesErrorMessage, teacherCoursesService } from '@/services/teacher/teacherCoursesService';

export interface ConversationTargets {
  /** Apoderado: sus hijos. Docente: sus cursos. */
  primary: Option[];
  primaryLoading: boolean;
  primaryError: string | null;
  /** Apoderado: los docentes del hijo elegido. Docente: los alumnos del curso elegido. */
  secondary: Option[];
  secondaryLoading: boolean;
  secondaryError: string | null;
}

interface Loaded { key: string; options: Option[]; error: string | null }

/**
 * Opciones del formulario «Nueva conversación», solo mientras el modal está abierto.
 * - `GUARDIAN`: hijos (`GET /v1/guardian/students`) y, al elegir uno, sus docentes (`GET /v1/guardian/students/{id}/teachers`).
 * - `TEACHER`: cursos (`GET /v1/teacher/courses`) y, al elegir uno, sus alumnos (`GET /v1/teacher/courses/{id}/students`).
 * `selected` es el valor elegido en la primera lista (texto vacío si no hay). Cancela las peticiones al cerrar o cambiar la elección.
 */
export function useConversationTargets(mode: 'GUARDIAN' | 'TEACHER', open: boolean, selected: string): ConversationTargets {
  const [primary, setPrimary] = useState<Loaded | null>(null);
  const [secondary, setSecondary] = useState<Loaded | null>(null);
  const selectedId = Number(selected);
  const canTeachers = useCan('conversation.teachers');
  // Los docentes del hijo solo se piden con el permiso `conversation.teachers`; el docente lista alumnos de su curso.
  const hasSelection = selected !== '' && Number.isSafeInteger(selectedId) && selectedId > 0 && (mode === 'TEACHER' || canTeachers);

  useEffect(() => {
    if (!open) return;
    let current = true;
    const load = mode === 'GUARDIAN'
      ? getHijos().then(students => toStudentOptions(students))
      : teacherCoursesService.getCourses().then(courses => toCourseOptions(courses));
    load
      .then(options => { if (current) setPrimary({ key: mode, options, error: null }); })
      .catch(error => {
        if (current) setPrimary({ key: mode, options: [], error: mode === 'GUARDIAN' ? (error instanceof Error ? error.message : guardianStudentsErrorMessage(error)) : teacherCoursesErrorMessage(error) });
      });
    return () => { current = false; };
  }, [open, mode]);

  useEffect(() => {
    if (!open || !hasSelection) return;
    const controller = new AbortController();
    const key = `${mode}|${selected}`;
    const load = mode === 'GUARDIAN'
      ? messagingService.guardianStudentTeachers(selectedId, controller.signal).then(teachers => toTeacherOptions(teachers))
      : teacherCoursesService.getStudents(selectedId).then(students => toCourseStudentOptions(students));
    load
      .then(options => { if (!controller.signal.aborted) setSecondary({ key, options, error: null }); })
      .catch(error => {
        if (!controller.signal.aborted) setSecondary({ key, options: [], error: mode === 'GUARDIAN' ? messagingErrorMessage(error, 'teachers') : teacherCoursesErrorMessage(error) });
      });
    return () => controller.abort();
  }, [open, mode, selected, selectedId, hasSelection]);

  const primaryReady = open && primary?.key === mode;
  const secondaryReady = open && hasSelection && secondary?.key === `${mode}|${selected}`;
  return {
    primary: primaryReady ? primary.options : [],
    primaryLoading: open && !primaryReady,
    primaryError: primaryReady ? primary.error : null,
    secondary: secondaryReady ? secondary.options : [],
    secondaryLoading: open && hasSelection && !secondaryReady,
    secondaryError: secondaryReady ? secondary.error : null,
  };
}
