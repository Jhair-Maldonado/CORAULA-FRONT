// src/lib/mocks/mockAlumno.ts
import { MaterialesAlumnoData } from '@/types/alumno';

// PANTALLA 5: MATERIALES
export const MOCK_MATERIALES_ALUMNO: MaterialesAlumnoData = {
  totalMateriales: 24,
  espacioUsadoMb: 850,
  espacioTotalMb: 2048,
  materiales: [
    {
      id: 'mat-01',
      titulo: 'Guía de Álgebra Lineal - Cap. 4',
      curso: 'Matemática',
      docente: 'Prof. Marco Aurelio',
      fecha: '06/09/2026',
      formato: 'PDF',
      tamanio: '2.4 MB',
      urlDescarga: '#',
      semana: 'Semana 2'
    },
    {
      id: 'mat-01-2',
      titulo: 'Ejercicios de Matrices',
      curso: 'Matemática',
      docente: 'Prof. Marco Aurelio',
      fecha: '30/08/2026',
      formato: 'PDF',
      tamanio: '1.2 MB',
      urlDescarga: '#',
      semana: 'Semana 1'
    },
    {
      id: 'mat-02',
      titulo: 'Diapositivas: Vanguardismo Literario',
      curso: 'Comunicación',
      docente: 'Prof. Elena Valdivia',
      fecha: '05/09/2026',
      formato: 'PPTX',
      tamanio: '5.1 MB',
      urlDescarga: '#',
      semana: 'Semana 2'
    },
    {
      id: 'mat-02-2',
      titulo: 'Lectura: Poesía Contemporánea',
      curso: 'Comunicación',
      docente: 'Prof. Elena Valdivia',
      fecha: '28/08/2026',
      formato: 'PDF',
      tamanio: '3.4 MB',
      urlDescarga: '#',
      semana: 'Semana 1'
    },
    {
      id: 'mat-03',
      titulo: 'Manual de Laboratorio Químico N° 3',
      curso: 'Ciencia y Tecnología',
      docente: 'Prof. Carlos Rivas',
      fecha: '03/09/2026',
      formato: 'PDF',
      tamanio: '3.8 MB',
      urlDescarga: '#',
      semana: 'Semana 2'
    },
    {
      id: 'mat-04',
      titulo: 'Compendio de Historia del Perú Siglo XX',
      curso: 'Historia',
      docente: 'Prof. Andrés Morales',
      fecha: '01/09/2026',
      formato: 'PDF',
      tamanio: '4.2 MB',
      urlDescarga: '#',
      semana: 'Semana 2'
    },
    {
      id: 'mat-05',
      titulo: 'Audio & Vocabulary Guide Units 5-6',
      curso: 'Inglés',
      docente: 'Prof. Sarah Johnson',
      fecha: '28/08/2026',
      formato: 'ZIP',
      tamanio: '12.5 MB',
      urlDescarga: '#',
      semana: 'Semana 1'
    }
  ]
};
