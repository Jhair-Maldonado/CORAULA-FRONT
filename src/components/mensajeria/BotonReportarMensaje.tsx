import React from 'react';
import { Flag } from 'lucide-react';

interface BotonReportarMensajeProps {
  /** El mensaje ya tiene un reporte abierto: el botón queda deshabilitado como «Reportado». */
  reported: boolean;
  senderName: string;
  onClick: () => void;
  className?: string;
}

/** Botón «Reportar» de un mensaje ajeno (D6: no se muestra en mensajes propios; quien lo usa decide). */
export function BotonReportarMensaje({ reported, senderName, onClick, className = '' }: BotonReportarMensajeProps) {
  return (
    <button
      type="button"
      disabled={reported}
      onClick={onClick}
      title={reported ? 'Este mensaje ya fue reportado' : 'Reportar este mensaje a la Dirección'}
      aria-label={reported ? 'Mensaje reportado' : `Reportar el mensaje de ${senderName}`}
      className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-bold transition-colors ${
        reported ? 'bg-accent-soft text-accent cursor-default' : 'text-muted hover:bg-accent-soft hover:text-accent cursor-pointer'
      } ${className}`}
    >
      <Flag size={12} aria-hidden="true" className={reported ? 'fill-current' : ''} />
      <span>{reported ? 'Reportado' : 'Reportar'}</span>
    </button>
  );
}
