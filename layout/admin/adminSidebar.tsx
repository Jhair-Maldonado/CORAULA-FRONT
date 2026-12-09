'use client';

import React, { useState, useContext } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NotificationBell } from '@/components/notifications';
import { AuthContext } from '@/contexts/AuthContext';
import { canWithSession, type Action } from '@/config/permissions';
import {
  DashboardSquare01Icon, 
  TeacherIcon, 
  UserGroupIcon, 
  Task01Icon, 
  Shield01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Calendar01Icon,
  Calendar03Icon,
  Comment01Icon,
  ArrowDown01Icon,
  GridViewIcon,
  Folder01Icon,
  UserAdd01Icon,
  LicenseIcon,
  Menu01Icon,
  BookOpen01Icon,
  Logout01Icon,
  SmartPhone01Icon,
  SquareLockPasswordIcon,
  UserMultiple02Icon,
  Notification01Icon,
  Alert02Icon
} from 'hugeicons-react';
import { CHANGE_PASSWORD_ROUTE } from '@/utils/authRoutes';

type SubItem = {
  name: string;
  path: string;
  badge?: string | number;
};

type MenuItem = {
  name: string;
  path?: string;
  icon: any;
  badge?: string | number;
  subItems?: SubItem[];
  // When set, the item is shown only if the session can perform this action (src/config/permissions.ts).
  action?: Action;
};

type MenuSection = {
  sectionTitle: string;
  items: MenuItem[];
};

const MENU_SECTIONS: MenuSection[] = [
  {
    sectionTitle: 'Principal',
    items: [
      { name: 'Dashboard', path: '/administrador', icon: DashboardSquare01Icon },
    ]
  },
  {
    sectionTitle: 'Académico',
    items: [
      { name: 'Docentes', path: '/administrador/docentes', icon: TeacherIcon },
      { name: 'Alumnos', path: '/administrador/alumnos', icon: UserGroupIcon },
      { name: 'Cursos', path: '/administrador/cursos', icon: BookOpen01Icon },
      { name: 'Secciones', path: '/administrador/secciones', icon: GridViewIcon },
      { name: 'Periodos', path: '/administrador/periodos', icon: Calendar03Icon, action: 'period.read' },
      { name: 'Bimestres', path: '/administrador/bimestres', icon: Calendar01Icon },
      { name: 'Notas', path: '/administrador/notas', icon: Task01Icon },
    ]
  },
  {
    sectionTitle: 'Administrativo',
    items: [
        { name: 'Horarios', path: '/administrador/horario', icon: Calendar01Icon },
      { name: 'Matrícula', path: '/administrador/matricula', icon: LicenseIcon },
      { name: 'Justificaciones', path: '/administrador/justificaciones', icon: LicenseIcon, action: 'justification.read' },
      { name: 'Incidencias', path: '/administrador/incidencias', icon: Alert02Icon, action: 'incident.read' },
      { name: 'Vacantes', path: '/administrador/vacantes', icon: UserAdd01Icon, badge: 12 },
    ]
  },
  {
    sectionTitle: 'Sistema',
    items: [
      { name: 'Personal', path: '/administrador/personal', icon: UserMultiple02Icon, action: 'staff.manage' },
      { name: 'Dispositivos de asistencia', path: '/administrador/dispositivos', icon: SmartPhone01Icon, action: 'attendanceDevice.manage' },
      { name: 'Auditoría', path: '/administrador/auditoria', icon: Shield01Icon, action: 'audit.read' },
      { name: 'Mensajería', path: '/administrador/mensajeria', icon: Comment01Icon, action: 'messagingModeration.read' },
    ]
  }
];

export const AdminSidebar = () => {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [expandedMenus, setExpandedMenus] = useState<string[]>([]);
  const authContext = useContext(AuthContext);

  const handleLogout = () => {
    if (authContext) {
      authContext.logout();
    }
  };

  const toggleExpanded = (name: string) => {
    setExpandedMenus(prev => 
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
  };

  return (
    <aside className={`relative h-screen bg-white border-r border-line flex flex-col transition-all duration-300 ease-in-out shrink-0 select-none z-30 ${
      isCollapsed ? 'w-[72px]' : 'w-[230px]'
    }`}>
      
      {/* Header Estilo Minimalista (Shopall style) */}
      <div className={`h-16 flex items-center justify-between px-4 shrink-0 ${isCollapsed ? 'justify-center' : ''}`}>
        <div className="flex items-center gap-2.5">
          {/* Logo Icono */}
          <div className="w-8 h-8 rounded-xl bg-accent flex items-center justify-center text-white shadow-xs shrink-0 font-bold text-sm tracking-tight">
            C
          </div>

          {!isCollapsed && (
            <span className="text-ink font-bold text-lg tracking-tight">
              CORAULA
            </span>
          )}
        </div>

        {/* Botón Collapse « » */}
        <button 
          onClick={() => setIsCollapsed(!isCollapsed)}
          className={`w-7 h-7 rounded-lg hover:bg-neutral flex items-center justify-center text-muted hover:text-ink transition-colors cursor-pointer ${
            isCollapsed ? 'mt-2' : ''
          }`}
          title={isCollapsed ? "Expandir sidebar" : "Contraer sidebar"}
        >
          {isCollapsed ? (
            <span className="text-xs font-bold font-mono">»</span>
          ) : (
            <span className="text-xs font-bold font-mono">«</span>
          )}
        </button>
      </div>

      {/* Selector de Plantel / Sede Minimalista */}
      <div className="px-3 mb-2 relative z-20">
        {!isCollapsed ? (
          <div className="flex items-center justify-between p-2 rounded-xl bg-neutral/60 border border-line/60 hover:bg-neutral transition-colors cursor-pointer">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-6 h-6 rounded-lg bg-accent text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                S
              </div>
              <div className="flex flex-col truncate">
                <span className="text-ink text-xs font-bold truncate leading-tight">Sede Central</span>
                <span className="text-muted text-[10px] font-medium leading-tight">Santa Rosa</span>
              </div>
            </div>
            <ArrowDown01Icon size={12} className="text-muted shrink-0 ml-1" />
          </div>
        ) : (
          <div className="relative group flex justify-center">
            <div 
              title="Sede Central · Santa Rosa"
              className="w-8 h-8 rounded-xl bg-neutral/80 border border-line flex items-center justify-center text-accent font-bold text-xs cursor-pointer"
            >
              S
            </div>
          </div>
        )}
      </div>

      {/* Navegación por Secciones con scroll interno oculto */}
      <nav className="flex-1 flex flex-col gap-4 px-3 py-2 overflow-y-auto hide-scrollbar">
        {MENU_SECTIONS.map((section) => (
          <div key={section.sectionTitle} className="flex flex-col gap-0.5">
            
            {/* Título de Sección */}
            {!isCollapsed ? (
              <span className="px-2 text-[10px] font-bold text-muted/70 uppercase tracking-wider mb-1">
                {section.sectionTitle}
              </span>
            ) : (
              <span className="text-[9px] font-bold text-muted/60 text-center tracking-wider mb-1 truncate px-0.5">
                {section.sectionTitle.slice(0, 4)}
              </span>
            )}

            {/* Items */}
            {section.items.filter(item => !item.action || canWithSession(authContext, item.action)).map((item) => {
              const isActive = pathname === item.path || (item.path !== '/administrador' && item.path && pathname.startsWith(item.path));
              
              return (
                <div key={item.name} className="relative group">
                  <Link
                    href={item.path!}
                    title={isCollapsed ? item.name : undefined}
                    className={`flex items-center justify-between rounded-xl transition-all font-sans text-xs relative ${
                      isCollapsed 
                        ? 'justify-center w-9 h-9 mx-auto' 
                        : 'px-2.5 h-8.5'
                    } ${
                      isActive 
                        ? 'bg-accent/10 text-accent font-bold' 
                        : 'text-ink hover:bg-neutral/70 font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <item.icon 
                        size={16} 
                        className={`shrink-0 ${isActive ? 'text-accent' : 'text-muted'}`} 
                      />
                      {!isCollapsed && (
                        <span className="truncate">{item.name}</span>
                      )}
                    </div>

                    {/* Indicador o Badge */}
                    {!isCollapsed && (
                      <div className="flex items-center gap-1">
                        {item.badge && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${
                            isActive ? 'bg-accent text-white' : 'text-muted bg-neutral border border-line/40'
                          }`}>
                            {item.badge}
                          </span>
                        )}
                        {isActive && !item.badge && (
                          <div className="w-1.5 h-1.5 rounded-full bg-accent" />
                        )}
                      </div>
                    )}

                    {/* Indicador de punto activo cuando está colapsado */}
                    {isCollapsed && isActive && (
                      <div className="absolute right-1 top-1 w-1.5 h-1.5 rounded-full bg-accent" />
                    )}
                  </Link>
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer / Usuario con opción de Salir */}
      <div className="p-3 border-t border-line shrink-0 relative z-20 flex flex-col gap-2">
        {!isCollapsed ? (
          <div className="flex items-center justify-between p-1.5 rounded-xl bg-neutral/40 border border-line/60">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-7 h-7 rounded-full bg-accent-soft text-accent font-bold text-xs flex items-center justify-center shrink-0 border border-accent/20">
                HG
              </div>
              <div className="flex flex-col truncate">
                <span className="text-ink text-xs font-bold truncate leading-tight">Hecham GAZHI</span>
                <span className="text-muted text-[10px] truncate leading-tight">admin@coraula.edu.pe</span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <NotificationBell
                placement="beside"
                triggerClassName="relative p-1.5 rounded-lg text-muted hover:text-ink hover:bg-neutral transition-colors shrink-0 cursor-pointer"
                icon={<Notification01Icon size={16} aria-hidden="true" />}
              />
              <Link
                href={CHANGE_PASSWORD_ROUTE}
                className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-neutral transition-colors shrink-0"
                title="Cambiar contraseña"
                aria-label="Cambiar contraseña"
              >
                <SquareLockPasswordIcon size={16} />
              </Link>
              <button
                onClick={handleLogout}
                disabled={authContext?.loggingOut}
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
                title="Cerrar sesión"
              >
                <Logout01Icon size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className="relative group flex flex-col items-center gap-2">
            <NotificationBell
              placement="beside"
              triggerClassName="relative w-8 h-8 rounded-xl bg-white border border-line text-muted flex items-center justify-center hover:text-ink hover:bg-neutral transition-colors cursor-pointer"
              icon={<Notification01Icon size={16} aria-hidden="true" />}
            />
            <Link
              href={CHANGE_PASSWORD_ROUTE}
              title="Cambiar contraseña"
              aria-label="Cambiar contraseña"
              className="w-8 h-8 rounded-xl bg-white border border-line text-muted flex items-center justify-center hover:text-ink hover:bg-neutral transition-colors"
            >
              <SquareLockPasswordIcon size={16} />
            </Link>
            <button
              onClick={handleLogout}
                disabled={authContext?.loggingOut}
              title="Cerrar sesión"
              className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer hover:bg-rose-100 transition-colors"
            >
              <Logout01Icon size={16} />
            </button>
          </div>
        )}
      </div>

    </aside>
  );
};
