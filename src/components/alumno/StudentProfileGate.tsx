'use client';

import React from 'react';
import { UserX } from 'lucide-react';
import { useStudentProfile } from '@/components/alumno/StudentProfileContext';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { STUDENT_NOT_ENROLLED_MESSAGE, STUDENT_NO_ACCESS, STUDENT_SESSION_EXPIRED } from '@/services/student/studentErrors';

interface StudentProfileGateProps {
  /** Esqueleto que se muestra mientras carga el perfil. */
  loading: React.ReactNode;
  /** Vista con datos: solo se monta con el perfil listo, así que sus consultas nunca salen sin matrícula. */
  children: React.ReactNode;
}

/**
 * Puerta de las vistas del portal del Alumno según `StudentProfileProvider`: con el perfil en 404 (`STUDENT_NOT_FOUND` o
 * `STUDENT_NOT_ENROLLED`) muestra solo el estado «sin matrícula» y no deja que la vista pida nada más.
 */
export function StudentProfileGate({ loading, children }: StudentProfileGateProps) {
  const { status, failureStatus, reload } = useStudentProfile();
  if (status === 'loading') return <>{loading}</>;
  if (status === 'notFound') {
    return (
      <EmptyState
        icon={<UserX className="w-7 h-7" />}
        title={STUDENT_NOT_ENROLLED_MESSAGE}
        description="Tu perfil de estudiante no está disponible. Cuando tengas una matrícula activa, tu información aparecerá aquí."
      />
    );
  }
  if (status === 'error') {
    const message = failureStatus === 403 ? STUDENT_NO_ACCESS
      : failureStatus === 401 ? STUDENT_SESSION_EXPIRED
        : 'No se pudo cargar tu perfil de estudiante. Intenta nuevamente.';
    return <ErrorState title="No pudimos cargar tu perfil" message={message} onRetry={reload} />;
  }
  return <>{children}</>;
}
