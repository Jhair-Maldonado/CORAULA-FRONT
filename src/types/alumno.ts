// src/types/alumno.ts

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
