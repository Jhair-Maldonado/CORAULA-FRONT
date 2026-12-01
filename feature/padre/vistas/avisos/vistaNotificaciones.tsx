'use client';

import React from 'react';
import { NotificationPanel } from '@/components/notifications';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import { useCan } from '@/hooks/useCan';
import { useNotifications } from '@/hooks/useNotifications';

/**
 * Notificaciones del apoderado (FRONT #185): bandeja completa de `GET /v1/me/notifications` con el filtro «Todas / No leídas».
 * Las notificaciones son del usuario, no de un hijo, así que la vista no usa el selector de hijo. El título de la página
 * («Notificaciones») lo pone el navbar del portal (`padreTituloDeRuta`).
 */
export default function VistaNotificaciones() {
  const allowed = useCan('notifications.inbox');
  const notifications = useNotifications({ list: allowed });

  if (!allowed) {
    return <p role="alert" className="p-6 text-center text-[11px] font-bold text-muted">{FORBIDDEN_ACTION_MESSAGE}</p>;
  }

  return (
    <div className="flex flex-col h-full animate-in fade-in w-full">
      <NotificationPanel notifications={notifications} mode="page" className="h-full" />
    </div>
  );
}
