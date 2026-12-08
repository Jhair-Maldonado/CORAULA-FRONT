'use client';
import PantallaPrinciaplPadre from '../../../feature/padre/vistas/pantallaPrincipal/pantallaPrincipalPadre';
import { ModuloPendiente } from '../../../feature/padre/vistas/moduloPendiente/moduloPendiente';
import { guardianModuloUsaBackend } from '@/services/padres/guardianModules';

// FRONT #214: módulo 'inicio' registrado; en MOCK, el adaptador simulado de httpClient responde los servicios.
export default function PadreGlobalDashboardPage() {
  if (!guardianModuloUsaBackend('inicio')) {
    return <ModuloPendiente titulo="Panel general" descripcion="Resumen del estudiante: libreta, asistencia e incidencias." />;
  }
  return <PantallaPrinciaplPadre />;
}
