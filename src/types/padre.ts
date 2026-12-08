// src/types/padre.ts

export type NivelEducativo = 'Inicial' | 'Primaria' | 'Secundaria';

export type EstadoEstudiante = 'Activo' | 'Inactivo' | 'Suspendido';

export type EstadoPension = 'Al Día' | 'Pagado' | 'Pendiente' | 'Vencido';

export interface PadrePerfil {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  correo: string;
  parentesco: 'Padre' | 'Madre' | 'Apoderado' | 'Tutor Legal';
  direccion?: string;
  ocupacion?: string;
  hijos: HijoResumen[];
}

export interface HijoResumen {
  id: string;
  nombres: string;
  apellidos: string;
  nombreCompleto: string;
  dni: string;
  codigoEstudiante: string;
  grado: string; // Ej: "4° Grado"
  nivel: NivelEducativo | null;
  asistenciaDelta?: number; 
  asistencia: number | null; // null = sin datos del backend
  seccion: string; // Ej: "A"
  seccionId: string;
  fotoUrl?: string;
  tutor: string;
  curso?: string;
  tutorEmail?: string;
  tutorTelefono?: string;
  estado: EstadoEstudiante | null;
  promedioGeneral: number | null;
  promedio: number | null;
  promedioDelta?: number;
  porcentajeAsistencia: number | null;
  tareasTotales: number | null;
  tareasEntregadas: number | null;
  faltasSinJustificar: number | null;
  estadoPension: EstadoPension | null;
  avisosPendientes: number | null;
  incidenciasCount?: number; // Cary.pen: "0 Incidencias", "1 Incidencia", "3 Incidencias"
  // Detalle adicional
  fechaNacimiento?: string;
  tipoSangre?: string;
  alergias?: string;
  seguroMedico?: string;
  conducta?: 'Buena' | 'Regular' | 'Mala';
}
