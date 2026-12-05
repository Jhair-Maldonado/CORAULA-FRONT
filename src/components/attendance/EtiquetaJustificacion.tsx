import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { JustificationStatus } from '@/types/guardianAttendanceApi';

const CONFIG: Record<JustificationStatus, { label: string; badgeClass: string; icon: ReactNode }> = {
  PENDIENTE: { label: 'Justificación pendiente', badgeClass: 'bg-white text-warning-ink border-warning-ink/30', icon: <Clock size={12} aria-hidden="true" /> },
  OBSERVADA: { label: 'Justificación observada', badgeClass: 'bg-white text-warning-ink border-warning-ink/30', icon: <AlertCircle size={12} aria-hidden="true" /> },
  APROBADA: { label: 'Justificación aprobada', badgeClass: 'bg-success text-success-ink border-success-ink/30', icon: <CheckCircle2 size={12} aria-hidden="true" /> },
  RECHAZADA: { label: 'Justificación rechazada', badgeClass: 'bg-accent-soft text-accent border-accent/30', icon: <AlertCircle size={12} aria-hidden="true" /> },
};

/**
 * Etiqueta del estado de la justificación de una fila de asistencia (docente y Dirección).
 * Lleva texto e ícono además del color (R7); sin justificación (`null` o `undefined`) no pinta nada.
 * Textos y tokens iguales a los de la tarjeta del apoderado (`diaAsistenciaCard.tsx`).
 */
export default function EtiquetaJustificacion({ status }: { status: JustificationStatus | null | undefined }) {
  if (!status) return null;
  const { label, badgeClass, icon } = CONFIG[status];
  return <span className={`w-fit inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-full border ${badgeClass}`}>{icon}<span>{label}</span></span>;
}
