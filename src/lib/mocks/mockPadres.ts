// src/lib/mocks/mockPadres.ts
import { PadrePerfil, HijoResumen } from '@/types/padre';

export const MOCK_PADRE_PERFIL: PadrePerfil = {
  id: 'padre-001',
  nombres: 'Roberto Carlos',
  apellidos: 'Fernández Silva',
  dni: '08765432',
  telefono: '+51 987 654 321',
  correo: 'roberto.fernandez@coraula.edu.pe',
  parentesco: 'Padre',
  direccion: 'Av. Las Palmeras 450, Urb. San Isidro',
  ocupacion: 'Ingeniero de Sistemas',
  hijos: [] // Se llena con MOCK_HIJOS
};

export const MOCK_HIJOS: HijoResumen[] = [
  {
    id: 'hijo-001',
    nombres: 'Sofía Elena',
    apellidos: 'Fernández Torres',
    nombreCompleto: 'Sofía Elena Fernández Torres',
    dni: '78451203',
    codigoEstudiante: 'EST-2026-042',
    grado: '4° Grado',
    nivel: 'Primaria',
    seccion: 'A',
    seccionId: 'sec-4a',
    fotoUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=150&auto=format&fit=crop&q=80',
    tutor: 'Prof. Carmen Morales Vega',
    tutorEmail: 'carmen.morales@coraula.edu.pe',
    tutorTelefono: '+51 971 234 567',
    estado: 'Activo',
    promedioGeneral: 17.8,
    porcentajeAsistencia: 96.5,
    estadoPension: 'Al Día',
    avisosPendientes: 2,
    incidenciasCount: 0, // Cary.pen: "0 Incidencias"
    asistencia: 96,
    asistenciaDelta: 2,
    promedio: 17.8,
    promedioDelta: 0.5,
    tareasEntregadas: 18,
    tareasTotales: 20,
    faltasSinJustificar: 0,
    conducta: 'Buena',
    fechaNacimiento: '2016-05-14',
    tipoSangre: 'O Positivo (O+)',
    alergias: 'Alergia al polen y penicilina',
    seguroMedico: 'Rímac Seguros Escolar - Póliza #44920'
  },
  {
    id: 'hijo-002',
    nombres: 'Mateo Alejandro',
    apellidos: 'Fernández Torres',
    nombreCompleto: 'Mateo Alejandro Fernández Torres',
    dni: '72194830',
    codigoEstudiante: 'EST-2024-118',
    grado: '2° Año',
    nivel: 'Secundaria',
    seccion: 'B',
    seccionId: 'sec-2b',
    fotoUrl: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150&auto=format&fit=crop&q=80',
    tutor: 'Lic. Javier Mendoza Salazar',
    tutorEmail: 'javier.mendoza@coraula.edu.pe',
    tutorTelefono: '+51 982 765 432',
    estado: 'Activo',
    promedioGeneral: 16.2,
    porcentajeAsistencia: 92.0,
    estadoPension: 'Pendiente',
    avisosPendientes: 1,
    incidenciasCount: 1, // Cary.pen: "1 Incidencia"
    asistencia: 92,
    asistenciaDelta: -1.5,
    promedio: 16.2,
    promedioDelta: -0.2,
    tareasEntregadas: 12,
    tareasTotales: 15,
    faltasSinJustificar: 1,
    conducta: 'Regular',
    fechaNacimiento: '2012-09-21',
    tipoSangre: 'A Positivo (A+)',
    alergias: 'Ninguna conocida',
    seguroMedico: 'Pacífico Salud Escolar - Póliza #88310'
  }
];

MOCK_PADRE_PERFIL.hijos = MOCK_HIJOS;
