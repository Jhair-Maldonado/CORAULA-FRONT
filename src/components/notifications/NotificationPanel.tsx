'use client';

import React from 'react';
import { Bell } from 'lucide-react';
import type { UseNotifications, NotificationsFilter } from '@/hooks/useNotifications';
import { NotificationItem } from './NotificationItem';

const FILTERS: readonly { value: NotificationsFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'unread', label: 'No leídas' },
];

interface NotificationPanelProps {
  /** Estado de la bandeja (`useNotifications({ list: true })`). */
  notifications: UseNotifications;
  /** `dropdown`: desplegable de la campana, con encabezado. `page`: bandeja completa dentro de una vista. */
  mode?: 'dropdown' | 'page';
  className?: string;
  /** Identificador del panel, para `aria-controls` de la campana. */
  id?: string;
}

/**
 * Bandeja de notificaciones: filtro «Todas / No leídas», estados de carga, error con «Reintentar», vacío y 403,
 * lista y «Cargar más». No conoce el origen de los datos (R2): recibe el estado del hook.
 */
export const NotificationPanel: React.FC<NotificationPanelProps> = ({ notifications, mode = 'dropdown', className = '', id }) => {
  const { filter, setFilter, items, loading, error, forbidden, hasMore, loadingMore, notice, loadMore, reload, markRead } = notifications;
  const page = mode === 'page';

  return (
    <section
      id={id}
      aria-label="Notificaciones"
      className={`bg-white border border-line rounded-xl overflow-hidden flex flex-col ${page ? 'shadow-sm min-h-[500px]' : 'shadow-lg max-h-[70vh]'} ${className}`}
    >
      {!page && (
        <div className="px-4 pt-3 pb-1">
          <h2 className="text-sm font-black text-ink">Notificaciones</h2>
        </div>
      )}

      <div role="group" aria-label="Filtrar notificaciones" className="p-3 border-b border-line bg-neutral/30 flex items-center gap-2">
        {FILTERS.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => setFilter(option.value)}
            className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${
              filter === option.value ? 'bg-ink text-white' : 'bg-white border border-line text-muted hover:bg-neutral'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {notice && <p role="status" className="px-4 py-2 text-[11px] font-bold text-warning-ink bg-neutral border-b border-line">{notice}</p>}

      <div className="flex-1 overflow-y-auto flex flex-col">
        {loading ? (
          <p role="status" className="flex-1 flex items-center justify-center p-8 text-[11px] font-bold text-muted">Cargando notificaciones…</p>
        ) : forbidden ? (
          <div role="alert" className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <p className="text-[12px] font-black text-ink">No tienes permiso para ver tus notificaciones.</p>
          </div>
        ) : error ? (
          <div role="alert" className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-[12px] font-bold text-accent">{error}</p>
            <button
              type="button"
              onClick={reload}
              className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-line text-ink hover:bg-neutral focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
            >
              Reintentar
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted">
            <Bell size={32} className="mb-2 opacity-30" aria-hidden="true" />
            <p className="text-[11px] font-bold">{filter === 'unread' ? 'No tienes notificaciones sin leer' : 'No tienes notificaciones'}</p>
            <p className="text-[10px]">{filter === 'unread' ? 'Cuando llegue una nueva, aparecerá aquí.' : 'Los avisos del colegio aparecerán aquí.'}</p>
          </div>
        ) : (
          <ul>
            {items.map(item => <NotificationItem key={item.id} item={item} onSelect={markRead} clamp={!page} />)}
          </ul>
        )}

        {!loading && !error && !forbidden && hasMore && (
          <div className="p-3 flex justify-center border-t border-line">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-line text-ink hover:bg-neutral disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
            >
              {loadingMore ? 'Cargando…' : 'Cargar más'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
