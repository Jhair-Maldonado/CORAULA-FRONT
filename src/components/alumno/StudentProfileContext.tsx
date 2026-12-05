// src/components/alumno/StudentProfileContext.tsx
'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isCancel } from 'axios';
import { studentProfileService } from '@/services/student/studentProfileService';
import { toStudentProfileView, type StudentProfileView } from '@/adapters/studentProfileAdapter';
import type { StudentMeResponse } from '@/types/studentProfileApi';

/** `notFound`: el backend no encontró al estudiante o no tiene matrícula (404). `error`: cualquier otro fallo. */
export type StudentProfileStatus = 'loading' | 'ready' | 'notFound' | 'error';

export interface StudentProfileContextValue {
  status: StudentProfileStatus;
  /** Respuesta cruda de `/student/me`, para las vistas del portal que necesiten el contexto del alumno; null mientras carga o si falla. */
  student: StudentMeResponse | null;
  /** Datos de presentación del encabezado; con carga, 404 o error muestran «Sin dato». */
  view: StudentProfileView;
  /** Estado HTTP del fallo de `/student/me` cuando `status` es `error` (p. ej. 403); null si no hubo respuesta o no hay fallo. */
  failureStatus: number | null;
  /** Vuelve a pedir `/student/me` (botón «Reintentar»); el estado pasa a `loading`. */
  reload: () => void;
}

const StudentProfileContext = createContext<StudentProfileContextValue | undefined>(undefined);

const httpStatusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null)?.response?.status;

/**
 * Carga una sola vez el perfil del estudiante autenticado y lo comparte con todo el portal del Alumno.
 * Debe montarse dentro de `AuthGuard`, para que `/student/me` solo se pida con una sesión ESTUDIANTE válida.
 */
export const StudentProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<{ status: StudentProfileStatus; student: StudentMeResponse | null; failureStatus: number | null; revision: number }>({
    status: 'loading', student: null, failureStatus: null, revision: 0,
  });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    studentProfileService.getMe(controller.signal).then(
      student => { if (!controller.signal.aborted) setState({ status: 'ready', student, failureStatus: null, revision }); },
      (error: unknown) => {
        if (controller.signal.aborted || isCancel(error)) return;
        const failureStatus = httpStatusOf(error) ?? null;
        setState({ status: failureStatus === 404 ? 'notFound' : 'error', student: null, failureStatus, revision });
      },
    );
    return () => controller.abort();
  }, [revision]);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const value = useMemo<StudentProfileContextValue>(() => {
    // Mientras llega la respuesta de un reintento, el resultado anterior no se muestra.
    const current = state.revision === revision ? state : { status: 'loading' as const, student: null, failureStatus: null };
    return { status: current.status, student: current.student, failureStatus: current.failureStatus, view: toStudentProfileView(current.student), reload };
  }, [state, revision, reload]);

  return <StudentProfileContext.Provider value={value}>{children}</StudentProfileContext.Provider>;
};

/** Perfil del estudiante de la sesión. Solo dentro de `StudentProfileProvider`. */
export const useStudentProfile = (): StudentProfileContextValue => {
  const context = useContext(StudentProfileContext);
  if (!context) throw new Error('useStudentProfile debe usarse dentro de StudentProfileProvider');
  return context;
};
