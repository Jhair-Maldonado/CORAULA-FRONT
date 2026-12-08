import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import type { GuardianStudentResponse } from '@/types/guardianApi';
import { PadrePerfil, HijoResumen } from '@/types/padre';

import { MOCK_PADRE_PERFIL } from '@/lib/mocks/mockPadres';

// Retardo simulado
const mockDelay = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getPadrePerfil(): Promise<PadrePerfil> {
  await mockDelay(250);
  return { ...MOCK_PADRE_PERFIL };
}

export function guardianStudentsErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) return 'La sesión ha expirado. Vuelve a iniciar sesión.';
    if (status === 403) return 'Tu cuenta no tiene un perfil de apoderado activo.';
    if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  }
  return 'No se pudo cargar la lista de estudiantes vinculados.';
}

// Solo se mapea lo que expone GET /v1/guardian/students; el resto queda vacío o null (sin datos).
export function mapGuardianStudent(s: GuardianStudentResponse): HijoResumen {
  return {
    id: String(s.studentId),
    nombres: s.fullName,
    apellidos: '',
    nombreCompleto: s.fullName,
    dni: '',
    codigoEstudiante: s.studentCode ?? '',
    grado: s.grade != null ? `${s.grade}° Grado` : '',
    nivel: null,
    asistencia: null,
    porcentajeAsistencia: null,
    seccion: s.sectionName ?? '',
    seccionId: '',
    tutor: '',
    estado: null,
    promedioGeneral: null,
    promedio: null,
    tareasTotales: null,
    tareasEntregadas: null,
    faltasSinJustificar: null,
    estadoPension: null,
    avisosPendientes: null
  };
}

// Módulo 'hijos' registrado (guardianModules.ts): siempre el servicio real; en MOCK lo responde el adaptador simulado.
export async function getHijos(): Promise<HijoResumen[]> {
  let data: unknown;
  try {
    data = (await httpClient.get<GuardianStudentResponse[]>('/v1/guardian/students')).data;
  } catch (error) {
    throw new Error(guardianStudentsErrorMessage(error));
  }
  if (!Array.isArray(data)) throw new Error(guardianStudentsErrorMessage(null));
  return data.map(mapGuardianStudent);
}
