'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { canRetryMessage } from '@/adapters/guardianHomeAdapter';
import type { GuardianAttendanceRecentState } from '@/hooks/useGuardianAttendanceMonth';
import { EstadoHoyCard } from '../../justificacion/component/estadoHoyCard';
import { ResumenAsistencia } from '../../asistencia/component/resumenAsistencia';
import { BloqueCarga, BloqueError, BloqueVacio, ENLACE_PANEL } from './bloquesEstado';

/** Asistencia de los últimos 30 días del hijo activo: estado de hoy y resumen; el detalle está en `/padre/asistencia`. */
export function TabAsistencia({ attendance }: { attendance: GuardianAttendanceRecentState }) {
  const router = useRouter();
  if (attendance.loading) return <BloqueCarga etiqueta="Cargando asistencia" className="h-48" />;
  if (attendance.error) return <BloqueError message={attendance.error} onRetry={canRetryMessage(attendance.error) ? attendance.reload : undefined} />;
  const summary = attendance.summary;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[11px] font-black uppercase tracking-wider text-ink">Asistencia de los últimos 30 días</h3>
        <Link href="/padre/asistencia" className={ENLACE_PANEL}>Ver detalle</Link>
      </div>
      <EstadoHoyCard status={attendance.today} loading={false} error={null} onRetry={attendance.reload} onJustificar={() => router.push('/padre/justificacion')} />
      {!summary || summary.total === 0
        ? <BloqueVacio titulo="Sin asistencia registrada" detalle="No hay sesiones con asistencia registrada en los últimos 30 días." />
        : <ResumenAsistencia summary={summary} />}
    </div>
  );
}
