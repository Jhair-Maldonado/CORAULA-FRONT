// src/app/alumno/layout.tsx
'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { AlumnoSidebar } from '../../../layout/alumno/alumnoSidebar'; 
import { AlumnoNavbar } from '../../../layout/alumno/alumnoNavbar'; 
import { AuthGuard } from '@/components/AuthGuard';
import { StudentProfileProvider } from '@/components/alumno/StudentProfileContext';
import { AvisoModuloSimulado } from '@/components/ui/AvisoModuloSimulado';
import { Menu } from 'lucide-react';

/** Rutas del portal que ya muestran datos reales (FRONT #171, #172, #173, #174 y #187): sin aviso de «módulo en construcción». */
const REAL_DATA_PATHS: readonly string[] = ['/alumno', '/alumno/horario', '/alumno/asistencia', '/alumno/calificaciones', '/alumno/mensajes'];
const hasRealData = (path: string | null): boolean => REAL_DATA_PATHS.includes((path ?? '').replace(/\/+$/, '') || '/');

function AlumnoLayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  const getPageTitle = (path: string) => {
    if (path === '/alumno') return 'Panel General';
    if (path.includes('/asistencia')) return 'Asistencia';
    if (path.includes('/calificaciones')) return 'Calificaciones';
    if (path.includes('/horario')) return 'Horario';
    if (path.includes('/materiales')) return 'Materiales';
    if (path.includes('/mensajes')) return 'Mensajería';
    return 'Portal de Alumnos';
  };

  return (
    <div className="flex h-screen w-full bg-canvas font-sans overflow-hidden text-ink">
      {/* Sidebar (Siempre visible en desktop) */}
      <AlumnoSidebar />

      {/* Contenedor Principal con Scroll */}
      <div className="flex-1 flex flex-col h-full overflow-y-auto overflow-x-hidden custom-scrollbar relative bg-slate-50">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-40 bg-white border-b border-line shadow-sm flex justify-center shrink-0">
          <div className="w-full max-w-[1600px] px-4 sm:px-6 h-16 flex items-center justify-between">
            {/* Lado Izquierdo: Título y Mobile Menu Button */}
            <div className="flex items-center gap-3">
              <button className="md:hidden text-muted hover:text-ink">
                <Menu size={20} />
              </button>
              <h1 className="text-sm font-black text-ink uppercase tracking-wider hidden sm:block">
                {getPageTitle(pathname)}
              </h1>
            </div>

            {/* Reusable Indicador de Sesión */}
            <div className="flex items-center gap-4">
              <AlumnoNavbar />
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 w-full mx-auto pb-16 max-w-[1200px] flex flex-col">
          {/* Inicio, horario, asistencia, calificaciones y mensajes ya leen datos reales; el aviso sigue en las vistas con datos de demostración: materiales (#52). */}
          <AvisoModuloSimulado activo={!hasRealData(pathname)} />
          {children}
        </main>
      </div>
    </div>
  );
}

export default function AlumnoLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['ESTUDIANTE']}>
      <StudentProfileProvider>
        <AlumnoLayoutContent>{children}</AlumnoLayoutContent>
      </StudentProfileProvider>
    </AuthGuard>
  );
}
