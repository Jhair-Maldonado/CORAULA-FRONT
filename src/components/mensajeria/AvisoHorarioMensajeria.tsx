import React from 'react';
import { OUTSIDE_HOURS_NOTICE, SENDING_NOTICE } from '@/lib/messagingSchedule';

interface AvisoHorarioMensajeriaProps {
  /** Si es false, el envío está deshabilitado y se explica por qué. */
  withinHours: boolean;
  className?: string;
}

/** Aviso de la mensajería: horario de envío (8:00 a 18:00) y ausencia de adjuntos. Fuera de horario añade el motivo del bloqueo. */
export function AvisoHorarioMensajeria({ withinHours, className = '' }: AvisoHorarioMensajeriaProps) {
  return (
    <div className={`text-[11px] leading-snug ${className}`}>
      <p className="text-muted">{SENDING_NOTICE}</p>
      {!withinHours && (
        <p role="status" className="mt-1 rounded-lg border border-line bg-accent-soft px-2.5 py-1.5 font-semibold text-warning-ink">
          {OUTSIDE_HOURS_NOTICE}
        </p>
      )}
    </div>
  );
}
