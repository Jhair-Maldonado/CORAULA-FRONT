'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { unreadBadge } from '@/adapters/notificationsAdapter';
import { useCan } from '@/hooks/useCan';
import { useNotifications } from '@/hooks/useNotifications';
import { NotificationPanel } from './NotificationPanel';

interface NotificationBellProps {
  /** Clases del botón: cada portal conserva el estilo de su cabecera (R1). */
  triggerClassName?: string;
  /** Icono del botón; por defecto, la campana de lucide. */
  icon?: React.ReactNode;
  /** `below`: el desplegable se abre debajo, alineado a la derecha. `beside`: se abre a la derecha del botón (menús laterales). */
  placement?: 'below' | 'beside';
  className?: string;
}

const PLACEMENT: Readonly<Record<NonNullable<NotificationBellProps['placement']>, string>> = {
  below: 'right-0 top-full mt-2',
  beside: 'left-full bottom-0 ml-2',
};

/**
 * Campana con contador de no leídas y desplegable de la bandeja. Solo se muestra (y solo consulta) si la sesión puede
 * `notifications.inbox`. La insignia indica «9+» desde 10 y el `aria-label` lleva el número exacto de pendientes.
 * Escape cierra el panel y devuelve el foco al botón; un clic fuera también lo cierra.
 */
export const NotificationBell: React.FC<NotificationBellProps> = ({
  triggerClassName = 'relative p-2 rounded-lg text-muted hover:text-ink hover:bg-neutral transition-colors cursor-pointer',
  icon,
  placement = 'below',
  className = '',
}) => {
  const allowed = useCan('notifications.inbox');
  const [open, setOpen] = useState(false);
  const notifications = useNotifications({ counter: allowed, list: allowed && open });
  const { unread, reload } = notifications;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!allowed) return null;

  const badge = unreadBadge(unread);
  const label = unread && unread > 0 ? `Notificaciones: ${unread} sin leer` : 'Notificaciones';

  return (
    <div ref={root} className={`relative inline-block ${className}`}>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => { if (!open) reload(); setOpen(value => !value); }}
        className={triggerClassName}
      >
        {icon ?? <Bell size={18} aria-hidden="true" />}
        {badge && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[9px] font-black leading-4 text-center ring-2 ring-white"
          >
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className={`absolute z-50 w-[22rem] max-w-[calc(100vw-2rem)] ${PLACEMENT[placement]}`}>
          <NotificationPanel id={panelId} notifications={notifications} mode="dropdown" />
        </div>
      )}
    </div>
  );
};
