// src/types/alumno.ts

export type EstadoAsistenciaAlumno = 'Puntual' | 'Tardanza' | 'Justificada' | 'Inasistencia';

export type EstadoCalificacion = 'Aprobado' | 'Desaprobado';

export interface CursoCalificacionAlumno {
  id: string;
  curso: string;
  docenteTitular: string;
  examenes: number;
  tareas: number;
  participacion: number;
  promedio: number;
  notaFinal: number;
  estado: EstadoCalificacion;
}

export interface TendenciaProgresoItem {
  periodo: string; // Ej: "S1", "S2", ...
  nota: number;
  esActual?: boolean;
}

export interface CalificacionesAlumnoData {
  periodoActual: string; // Ej: "Semestre 1"
  fechaCorte: string; // Ej: "08 de septiembre"
  promedioGeneral: number;
  comparativaPeriodo: string; // Ej: "+0.8 vs. Semestre 0"
  tendenciaProgreso: TendenciaProgresoItem[];
  cursos: CursoCalificacionAlumno[];
}

export interface RegistroAsistenciaAlumno {
  id: string;
  fecha: string; // Ej: "Lun 08/09"
  hora: string; // Ej: "07:48 AM"
  metodo: string; // Ej: "Huella Biométrica" | "Supervisor Manual"
  estado: EstadoAsistenciaAlumno;
  observacion: string;
}

export interface ResumenAsistenciaAlumno {
  mesActual: string;
  porcentajeAsistencia: number;
  diasLectivos: number;
  asistenciasPuntuales: number;
  tardanzasRegistradas: number;
  faltasJustificadas: number;
  marcaciones: RegistroAsistenciaAlumno[];
}

export interface MaterialEstudioAlumno {
  id: string;
  titulo: string;
  curso: string;
  docente: string;
  fecha: string; // Ej: "06/09/2026"
  formato: 'PDF' | 'PPTX' | 'ZIP' | 'DOCX';
  tamanio: string; // Ej: "2.4 MB"
  urlDescarga?: string;
  semana?: string; // Ej: "Semana 1", "Semana 2"
}

export interface MaterialesAlumnoData {
  totalMateriales: number;
  espacioUsadoMb: number;
  espacioTotalMb: number;
  materiales: MaterialEstudioAlumno[];
}

export interface MensajeChatAlumno {
  id: string;
  emisorId: string;
  receptorId: string;
  contenido: string;
  hora: string;
  esPropio: boolean;
}

export interface ContactoDocenteAlumno {
  id: string;
  nombre: string;
  curso: string;
  esTutor: boolean;
  estado: 'En línea' | 'Desconectado';
  ubicacion: string; // Ej: "Aula 204 Pabellón B"
  ultimoMensaje: string;
  horaUltimoMensaje: string;
  mensajesNoLeidos: number;
  mensajes: MensajeChatAlumno[];
}
