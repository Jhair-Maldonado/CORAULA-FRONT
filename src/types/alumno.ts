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
