'use client';

import React from 'react';
import {
  Bell, BookOpen, CalendarClock, ClipboardCheck, FileCheck, FileText, GraduationCap, ScrollText, ShieldAlert, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import type { NotificationIconKey, NotificationItem as NotificationItemView, NotificationTone } from '@/adapters/notificationsAdapter';

const ICONS: Readonly<Record<NotificationIconKey, LucideIcon>> = {
  activity: ClipboardCheck,
  material: BookOpen,
  attendance: CalendarClock,
  incident: TriangleAlert,
  justification: FileCheck,
  deadline: CalendarClock,
  report: ScrollText,
  graduation: GraduationCap,
  warning: TriangleAlert,
  security: ShieldAlert,
  generic: Bell,
};

// Solo tokens de globals.css (R7). La prioridad también se dice con texto («Importante», «Urgente»), no solo con color.
const TONE_CLASSES: Readonly<Record<NotificationTone, { icon: string; badge: string }>> = {
  low: { icon: 'bg-neutral text-muted', badge: 'bg-neutral text-muted' },
  medium: { icon: 'bg-neutral text-ink', badge: 'bg-neutral text-ink' },
  high: { icon: 'bg-neutral text-warning-ink', badge: 'bg-neutral text-warning-ink' },
  emergency: { icon: 'bg-accent-soft text-accent', badge: 'bg-accent-soft text-accent' },
};

interface NotificationItemProps {
  item: NotificationItemView;
  /** Clic o Enter sobre la notificación: solo la marca como leída. */
  onSelect: (id: string) => void;
  /** Recorta el cuerpo a dos líneas (desplegable). En la página completa se muestra entero. */
  clamp?: boolean;
}

/** Una notificación de la bandeja. Un `<button>` real: se opera con teclado y anuncia si está sin leer. */
export const NotificationItem: React.FC<NotificationItemProps> = ({ item, onSelect, clamp = false }) => {
  const Icon = ICONS[item.icon] ?? Bell;
  const tone = TONE_CLASSES[item.tone];
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        onClick={() => onSelect(item.id)}
        className={`relative w-full flex items-start gap-3 p-3 text-left transition-colors hover:bg-neutral focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${item.read ? 'bg-neutral/30' : 'bg-white'}`}
      >
        {!item.read && <span aria-hidden="true" className="absolute left-1 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-accent" />}
        <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${tone.icon}`}>
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex flex-wrap items-center gap-1.5 mb-0.5">
            <span className="text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded bg-neutral text-muted">{item.typeLabel}</span>
            {item.priorityLabel && (
              <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${tone.badge}`}>{item.priorityLabel}</span>
            )}
            {!item.read && <span className="sr-only">Sin leer</span>}
          </span>
          <span className={`block text-[12px] leading-tight mb-1 ${item.read ? 'font-bold text-muted' : 'font-black text-ink'}`}>{item.title}</span>
          <span className={`block text-[11px] leading-snug ${clamp ? 'line-clamp-2 ' : ''}${item.read ? 'text-muted' : 'text-ink'}`}>{item.body}</span>
        </span>
        <time dateTime={item.dateTime ?? undefined} className={`shrink-0 text-[10px] font-bold whitespace-nowrap ${item.read ? 'text-muted' : 'text-accent'}`}>
          {item.dateLabel}
        </time>
      </button>
    </li>
  );
};
