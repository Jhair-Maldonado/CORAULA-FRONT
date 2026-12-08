'use client';

import React, { useState } from 'react';
import {
  Calendar01Icon,
  Task01Icon,
  Folder01Icon,
  DashboardSquare01Icon
} from 'hugeicons-react';
import { usePadre } from '@/components/padres/PadreContext';
import { useGuardianAttendanceRecent } from '@/hooks/useGuardianAttendanceMonth';
import { useGuardianPublishedReports } from '@/hooks/useGuardianPublishedReports';
import { useGuardianRecentIncidents } from '@/hooks/useGuardianRecentIncidents';
import { ChildSelectorCards } from './component/cardFichaHijo';
import { TabCalificaciones } from './component/tabCalificaciones';
import { TabAsistencia } from './component/tabAsistencia';
import { TabResumen } from './component/tabResumen';
import { ErrorState } from '@/components/ui/ErrorState';

type TabId = 'resumen' | 'calificaciones' | 'asistencia';

// DECISION(#214): la pestaña Horario se agregará cuando exista un endpoint de horario para el APODERADO; mientras tanto no se muestra.
// Pestañas tipo carpeta: la inactiva va un tono más oscuro cuanto más a la derecha (tokens de globals.css).
const TABS: { id: TabId; label: string; icon: typeof Task01Icon; inactive: string }[] = [
  { id: 'resumen', label: 'Resumen General', icon: DashboardSquare01Icon, inactive: 'bg-line' },
  { id: 'calificaciones', label: 'Calificaciones', icon: Task01Icon, inactive: 'bg-line/80' },
  { id: 'asistencia', label: 'Asistencia', icon: Calendar01Icon, inactive: 'bg-line/60' },
];

// ─────────────────────────────────────────────────────────────
// Sub-componente: Skeleton
// ─────────────────────────────────────────────────────────────
function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Cargando panel" className="space-y-6 animate-pulse">
      <div className="flex gap-4">
        {[...Array(3)].map((_, i) => <div key={i} className="h-20 w-[240px] bg-line rounded-2xl shrink-0"></div>)}
      </div>
      <div className="h-10 w-full bg-line rounded-t-xl"></div>
      <div className="h-96 w-full bg-line rounded-b-2xl rounded-tr-2xl"></div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Página Principal (Arquitectura Fichas)
// ─────────────────────────────────────────────────────────────
export default function PantallaPrincipalPadre() {
  // El contexto ya resuelve el hijo activo (el seleccionado o el primero vinculado).
  const { hijoActivo, hijos, isLoading, error, refreshPadreData } = usePadre();
  const selectedHijoId = hijoActivo?.id ?? '';
  const studentId = selectedHijoId || null;
  const [activeTab, setActiveTab] = useState<TabId>('resumen');

  // Una sola consulta por hijo (cancelada al cambiar de hijo); las pestañas reciben los datos y no vuelven a pedir.
  const reports = useGuardianPublishedReports(studentId);
  const attendance = useGuardianAttendanceRecent(studentId);
  const incidents = useGuardianRecentIncidents(studentId);

  if (isLoading) {
    return <div className="w-full"><DashboardSkeleton /></div>;
  }
  if (error) {
    return <ErrorState title="No se pudieron cargar tus estudiantes" message={error} onRetry={refreshPadreData} />;
  }
  if (!hijoActivo && hijos.length === 0) {
    return <div className="p-8 text-center text-muted font-medium">No hay hijos registrados en tu cuenta.</div>;
  }

  return (
    <div className="w-full space-y-6 animate-in fade-in duration-500">

      {/* 1. ZONA SUPERIOR: Selector de Hijos (Cards Horizontales) */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Folder01Icon size={20} className="text-muted" />
          <h2 className="text-[11px] font-bold text-muted uppercase tracking-wider">Fichas Estudiantiles</h2>
        </div>
        <ChildSelectorCards />
      </section>

      {/* 2. ZONA INFERIOR: Detalle del Hijo (Sistema de Tabs estilo Subcarpetas) */}
      <section className="mt-2">

        {/* Navegación de Pestañas (Folder Tabs) */}
        <div role="tablist" aria-label="Información del estudiante" className="flex overflow-x-auto hide-scrollbar pl-4">
          {TABS.map(({ id, label, icon: Icon, inactive }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-padre-${id}`}
              aria-selected={activeTab === id}
              aria-controls="panel-padre"
              onClick={() => setActiveTab(id)}
              className={`px-6 py-3 rounded-t-2xl font-bold text-[11px] transition-all whitespace-nowrap flex items-center gap-2
                ${activeTab === id
                  ? 'bg-white text-ink shadow-[0_-4px_10px_-5px_color-mix(in_srgb,var(--ink)_10%,transparent)] relative z-10'
                  : `${inactive} text-muted hover:bg-muted/25`}`}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {/* Contenido de la Pestaña Activa (Fondo Blanco, Borde Inferior) */}
        <div id="panel-padre" role="tabpanel" aria-labelledby={`tab-padre-${activeTab}`} className="bg-white rounded-b-2xl rounded-tr-2xl border border-line shadow-sm p-6 min-h-[300px]">
          {activeTab === 'resumen' && <TabResumen reports={reports} attendance={attendance} incidents={incidents} />}
          {activeTab === 'calificaciones' && <TabCalificaciones reports={reports} />}
          {activeTab === 'asistencia' && <TabAsistencia attendance={attendance} />}
        </div>
      </section>
    </div>
  );
}
