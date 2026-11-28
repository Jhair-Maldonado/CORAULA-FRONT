// src/lib/mocks/mockAlumno.ts
import {
  CalificacionesAlumnoData,
  ResumenAsistenciaAlumno,
  MaterialesAlumnoData,
  ContactoDocenteAlumno
} from '@/types/alumno';

/** Identificador del alumno de demostración en los mensajes simulados. */
export const MOCK_ALUMNO_ID = 'alu-rodrigo-2026';

// PANTALLA 3: CALIFICACIONES (REPLICA EXACTA DE LA IMAGEN DE REFERENCIA)
export const MOCK_CALIFICACIONES_ALUMNO: CalificacionesAlumnoData = {
  periodoActual: 'Semestre 1',
  fechaCorte: '08 de septiembre',
  promedioGeneral: 16.5,
  comparativaPeriodo: '+0.8 vs. Semestre 0',
  tendenciaProgreso: [
    { periodo: 'S1', nota: 14.5 },
    { periodo: 'S2', nota: 15.8 },
    { periodo: 'S3', nota: 14.0 },
    { periodo: 'S4', nota: 16.8 },
    { periodo: 'S5', nota: 15.9 },
    { periodo: 'S6', nota: 16.5, esActual: true }
  ],
  cursos: [
    {
      id: 'cur-mat-5b',
      curso: 'Matemática',
      docenteTitular: 'Prof. Marco Aurelio',
      examenes: 17.0,
      tareas: 16.5,
      participacion: 18.0,
      promedio: 16.9,
      notaFinal: 17,
      estado: 'Aprobado'
    },
    {
      id: 'cur-com-5b',
      curso: 'Comunicación',
      docenteTitular: 'Prof. Elena Valdivia',
      examenes: 16.0,
      tareas: 18.0,
      participacion: 17.5,
      promedio: 17.1,
      notaFinal: 17,
      estado: 'Aprobado'
    },
    {
      id: 'cur-cyt-5b',
      curso: 'Ciencia y Tecnología',
      docenteTitular: 'Prof. Carlos Rivas',
      examenes: 15.5,
      tareas: 16.0,
      participacion: 16.5,
      promedio: 16.0,
      notaFinal: 16,
      estado: 'Aprobado'
    },
    {
      id: 'cur-his-5b',
      curso: 'Historia',
      docenteTitular: 'Prof. Andrés Morales',
      examenes: 18.0,
      tareas: 17.0,
      participacion: 18.5,
      promedio: 17.8,
      notaFinal: 18,
      estado: 'Aprobado'
    },
    {
      id: 'cur-ing-5b',
      curso: 'Inglés',
      docenteTitular: 'Prof. Sarah Johnson',
      examenes: 17.5,
      tareas: 16.5,
      participacion: 17.0,
      promedio: 17.0,
      notaFinal: 17,
      estado: 'Aprobado'
    }
  ]
};

// PANTALLA 2: ASISTENCIA
export const MOCK_ASISTENCIA_ALUMNO: ResumenAsistenciaAlumno = {
  mesActual: 'Septiembre 2026',
  porcentajeAsistencia: 96.4,
  diasLectivos: 22,
  asistenciasPuntuales: 20,
  tardanzasRegistradas: 1,
  faltasJustificadas: 1,
  marcaciones: [
    {
      id: 'asi-01',
      fecha: 'Lun 08/09',
      hora: '07:48 AM',
      metodo: 'Huella Biométrica',
      estado: 'Puntual',
      observacion: 'Ingreso por Puerta Principal'
    },
    {
      id: 'asi-02',
      fecha: 'Vie 05/09',
      hora: '07:52 AM',
      metodo: 'Huella Biométrica',
      estado: 'Puntual',
      observacion: 'Ingreso normal'
    },
    {
      id: 'asi-03',
      fecha: 'Jue 04/09',
      hora: '08:14 AM',
      metodo: 'Supervisor Manual',
      estado: 'Tardanza',
      observacion: 'Retraso vehicular (14 min)'
    },
    {
      id: 'asi-04',
      fecha: 'Mie 03/09',
      hora: '07:45 AM',
      metodo: 'Huella Biométrica',
      estado: 'Puntual',
      observacion: 'Ingreso normal'
    },
    {
      id: 'asi-05',
      fecha: 'Mar 02/09',
      hora: '--:--',
      metodo: 'Justificación Médica',
      estado: 'Justificada',
      observacion: 'Certificado médico validado'
    },
    {
      id: 'asi-06',
      fecha: 'Lun 01/09',
      hora: '07:40 AM',
      metodo: 'Huella Biométrica',
      estado: 'Puntual',
      observacion: 'Ingreso regular'
    }
  ]
};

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

// PANTALLA 6: MENSAJES Y CHAT
export const MOCK_MENSAJES_DOCENTES: ContactoDocenteAlumno[] = [
  {
    id: 'doc-marco-aurelio',
    nombre: 'Prof. Marco Aurelio',
    curso: 'Matemática',
    esTutor: true,
    estado: 'En línea',
    ubicacion: 'Aula 204 Pabellón B',
    ultimoMensaje: 'El procedimiento está perfecto. Puedes apoyarte en el teorema de senos de la Guía 4 de Materiales.',
    horaUltimoMensaje: '10:15 AM',
    mensajesNoLeidos: 0,
    mensajes: [
      {
        id: 'msg-01',
        emisorId: 'doc-marco-aurelio',
        receptorId: 'alu-rodrigo-2026',
        contenido: 'Hola Rodrigo, estuve revisando los ejercicios de trigonometría que subiste.',
        hora: '10:12 AM',
        esPropio: false
      },
      {
        id: 'msg-02',
        emisorId: 'alu-rodrigo-2026',
        receptorId: 'doc-marco-aurelio',
        contenido: 'Buenos días profesor. Tenía dudas sobre la simplificación del problema 4 en el paso final.',
        hora: '10:14 AM',
        esPropio: true
      },
      {
        id: 'msg-03',
        emisorId: 'doc-marco-aurelio',
        receptorId: 'alu-rodrigo-2026',
        contenido: 'El procedimiento está perfecto. Puedes apoyarte en el teorema de senos de la Guía 4 de Materiales. ¡Nos vemos en clase!',
        hora: '10:15 AM',
        esPropio: false
      }
    ]
  },
  {
    id: 'doc-elena-valdivia',
    nombre: 'Prof. Elena Valdivia',
    curso: 'Comunicación',
    esTutor: false,
    estado: 'Desconectado',
    ubicacion: 'Sala de Profesores',
    ultimoMensaje: 'Tu ensayo fue recibido correctamente en el sistema escolar.',
    horaUltimoMensaje: 'Ayer',
    mensajesNoLeidos: 1,
    mensajes: [
      {
        id: 'msg-ev-01',
        emisorId: 'doc-elena-valdivia',
        receptorId: 'alu-rodrigo-2026',
        contenido: 'Tu ensayo fue recibido correctamente en el sistema escolar. Te enviaré las observaciones mañana.',
        hora: '04:30 PM',
        esPropio: false
      }
    ]
  },
  {
    id: 'doc-carlos-rivas',
    nombre: 'Prof. Carlos Rivas',
    curso: 'Ciencia y Tecnología',
    esTutor: false,
    estado: 'Desconectado',
    ubicacion: 'Laboratorio de Ciencias N° 2',
    ultimoMensaje: 'No olviden traer guardapolvo al laboratorio para la sesión práctica del viernes.',
    horaUltimoMensaje: '04/09',
    mensajesNoLeidos: 0,
    mensajes: [
      {
        id: 'msg-cr-01',
        emisorId: 'doc-carlos-rivas',
        receptorId: 'alu-rodrigo-2026',
        contenido: 'No olviden traer guardapolvo al laboratorio para la sesión práctica del viernes.',
        hora: '11:15 AM',
        esPropio: false
      }
    ]
  },
  {
    id: 'doc-coordinacion',
    nombre: 'Coordinación San Marcos',
    curso: 'Tutoría y Convivencia',
    esTutor: false,
    estado: 'Desconectado',
    ubicacion: 'Dirección Académica',
    ultimoMensaje: 'Recordatorio institucional: Reunión de delegados escolares programada para el miércoles.',
    horaUltimoMensaje: '02/09',
    mensajesNoLeidos: 2,
    mensajes: [
      {
        id: 'msg-co-01',
        emisorId: 'doc-coordinacion',
        receptorId: 'alu-rodrigo-2026',
        contenido: 'Recordatorio institucional: Reunión de delegados escolares programada para el miércoles en auditorio.',
        hora: '09:00 AM',
        esPropio: false
      }
    ]
  }
];
