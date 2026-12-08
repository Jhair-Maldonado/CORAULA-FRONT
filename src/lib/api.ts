// src/lib/api.ts
import {
  MaterialesAlumnoData
} from '@/types/alumno';

import {
  MOCK_MATERIALES_ALUMNO,
} from './mocks/mockAlumno';

import {
  CursoDocente,
  BloqueHorarioDocente,
  CursoDetalleDocente,
  AsistenciaCursoDocente,
  NotasCursoDocente,
  DocenteDashboardData,
  ClaseDocente
} from '@/types/docentes';

import {
  MOCK_CURSOS_DOCENTE,
  MOCK_HORARIO_HOY_DOCENTE,
  MOCK_CURSO_DETALLE_MATEMATICAS,
  MOCK_ASISTENCIA_DOCENTE,
  MOCK_ASISTENCIA_MAP,
  MOCK_NOTAS_DOCENTE,
  MOCK_NOTAS_MAP,
  MOCK_DOCENTE_DASHBOARD
} from './mocks/mockDocente';
import { isMockDataEnabled } from './mockMode';

// Determina si se usan mocks o backend real según variable de entorno
const USE_MOCKS = isMockDataEnabled();
// Módulos sin endpoints en el backend (#121): sirven datos de demostración aunque NEXT_PUBLIC_USE_MOCKS sea "false",
// y sus vistas muestran siempre el aviso de módulo en construcción. Al conectar uno, agrégalo a este conjunto.
type ModuloSinBackend = 'alumno';
const MODULOS_CON_BACKEND: ReadonlySet<ModuloSinBackend> = new Set<ModuloSinBackend>();
const simulated = (modulo: ModuloSinBackend) => USE_MOCKS || !MODULOS_CON_BACKEND.has(modulo);
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';

// Retardo simulado para validar estados de carga (Loading skeleton / spinners)
const mockDelay = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

// TODO(#176): getAuthToken, fetchWithAuth y coraula_token siguen en uso (alumno: materiales y mensajes; docente: chat; las funciones del apoderado ya se retiraron en #214); se retira junto con src/lib/api.ts.
/**
 * Obtiene el token de autenticación almacenado en el navegador (cliente)
 */
function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('coraula_token') || sessionStorage.getItem('coraula_token') || null;
}

/**
 * Cliente HTTP base para llamadas al backend real con autorización Bearer
 */
async function fetchWithAuth<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `Error HTTP ${response.status}: ${response.statusText}`;
    try {
      const errorJson = await response.json();
      if (errorJson.message) errorMessage = errorJson.message;
    } catch {
      // Ignorar error al parsear respuesta no JSON
    }
    throw new Error(errorMessage);
  }

  return response.json() as Promise<T>;
}

// ==========================================
// 9. MÓDULO ALUMNO (PORTAL DEL ESTUDIANTE)
// ==========================================

/**
 * Obtiene el repositorio de materiales y guías de estudio del alumno (Pantalla 5)
 */
export async function getMaterialesAlumno(
  curso?: string,
  formato?: string
): Promise<MaterialesAlumnoData> {
  if (simulated('alumno')) {
    await mockDelay(250);
    let mats = [...MOCK_MATERIALES_ALUMNO.materiales];
    if (curso && curso !== 'Todos los cursos') {
      mats = mats.filter(m => m.curso.toLowerCase() === curso.toLowerCase());
    }
    if (formato && formato !== 'Todos los archivos' && formato !== 'Todos') {
      mats = mats.filter(m => m.formato.toLowerCase() === formato.toLowerCase());
    }
    return {
      ...MOCK_MATERIALES_ALUMNO,
      materiales: mats,
      totalMateriales: mats.length
    };
  }
  // TODO(backend): Confirmar endpoint GET /alumno/materiales con filtros
  const query = new URLSearchParams();
  if (curso && curso !== 'Todos los cursos') query.set('curso', curso);
  if (formato && formato !== 'Todos los archivos') query.set('formato', formato);
  return fetchWithAuth<MaterialesAlumnoData>(`/alumno/materiales?${query.toString()}`);
}

// ==========================================
// 10. MÓDULO DOCENTE (PORTAL DEL PROFESOR)
// ==========================================

/**
 * Obtiene los datos consolidados del dashboard del docente (cursos y horario de hoy)
 */
export async function getDocenteDashboard(): Promise<DocenteDashboardData> {
  if (USE_MOCKS) {
    await mockDelay(250);
    return { ...MOCK_DOCENTE_DASHBOARD };
  }
  // TODO(backend): Confirmar endpoint GET /docente/dashboard
  return fetchWithAuth<DocenteDashboardData>('/docente/dashboard');
}

/**
 * Obtiene la lista de cursos asignados al docente autenticado (Frame J9iwQi)
 */
export async function getCursosDocente(): Promise<CursoDocente[]> {
  if (USE_MOCKS) {
    await mockDelay(200);
    return [...MOCK_CURSOS_DOCENTE];
  }
  // TODO(backend): Confirmar endpoint GET /docente/cursos
  return fetchWithAuth<CursoDocente[]>('/docente/cursos');
}

/**
 * Obtiene el detalle de un curso específico por su ID con sus semanas y clases (Frame Db3dl)
 */
export async function getCursoDetalleDocente(cursoId: string): Promise<CursoDetalleDocente> {
  if (USE_MOCKS) {
    await mockDelay(250);
    const encontrado = MOCK_CURSOS_DOCENTE.find(c => c.id === cursoId);
    if (encontrado && cursoId !== 'mat-3a') {
      return {
        ...MOCK_CURSO_DETALLE_MATEMATICAS,
        id: encontrado.id,
        nombre: encontrado.nombre,
        grado: encontrado.grado,
        seccion: encontrado.seccion,
        color: encontrado.color
      };
    }
    return { ...MOCK_CURSO_DETALLE_MATEMATICAS };
  }
  // TODO(backend): Confirmar endpoint GET /docente/cursos/:id
  return fetchWithAuth<CursoDetalleDocente>(`/docente/cursos/${encodeURIComponent(cursoId)}`);
}

/**
 * Obtiene el horario de clases de la jornada de hoy (Frame J9iwQi)
 */
export async function getHorarioHoyDocente(): Promise<BloqueHorarioDocente[]> {
  if (USE_MOCKS) {
    await mockDelay(200);
    return [...MOCK_HORARIO_HOY_DOCENTE];
  }
  // TODO(backend): Confirmar endpoint GET /docente/horario/hoy
  return fetchWithAuth<BloqueHorarioDocente[]>('/docente/horario/hoy');
}

/**
 * Registra o publica un nuevo material o clase en el curso (Frame fYgNB)
 */
export async function crearMaterialDocente(
  cursoId: string,
  data: {
    semanaNumero?: number;
    titulo: string;
    tipo: 'documento' | 'video' | 'ejercicios' | 'evaluacion';
    tieneTarea: boolean;
    archivoNombre?: string;
  }
): Promise<ClaseDocente> {
  if (USE_MOCKS) {
    await mockDelay(350);
    const nuevaClase: ClaseDocente = {
      id: `clase-${Date.now()}`,
      numero: 7,
      nombre: data.titulo,
      tipo: data.tipo,
      tieneTarea: data.tieneTarea,
      archivoNombre: data.archivoNombre || 'Material_Complementario.pdf',
      fecha: new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })
    };
    if (MOCK_CURSO_DETALLE_MATEMATICAS.semanas[0]) {
      MOCK_CURSO_DETALLE_MATEMATICAS.semanas[0].clases.push(nuevaClase);
    }
    return nuevaClase;
  }
  // TODO(backend): Confirmar endpoint POST /docente/cursos/:id/materiales
  return fetchWithAuth<ClaseDocente>(`/docente/cursos/${encodeURIComponent(cursoId)}/materiales`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

/**
 * Obtiene el reporte y lista de asistencia de estudiantes del curso (Frame Ud5N0 / kL1ib)
 */
export async function getAsistenciaCursoDocente(cursoId: string, mes?: string): Promise<AsistenciaCursoDocente> {
  if (USE_MOCKS) {
    await mockDelay(250);
    const curso = MOCK_CURSOS_DOCENTE.find(c => c.id === cursoId);
    const mockBase = MOCK_ASISTENCIA_MAP[cursoId] || MOCK_ASISTENCIA_DOCENTE;
    return {
      ...mockBase,
      cursoId: curso?.id || cursoId,
      cursoNombre: curso?.nombre || mockBase.cursoNombre,
      grado: curso?.grado || mockBase.grado,
      mes: mes || 'Septiembre 2026',
      estudiantes: mockBase.estudiantes.map(e => ({ ...e }))
    };
  }
  // TODO(backend): Confirmar endpoint GET /docente/asistencias?cursoId=:id&mes=:mes
  const query = new URLSearchParams({ cursoId });
  if (mes) query.set('mes', mes);
  return fetchWithAuth<AsistenciaCursoDocente>(`/docente/asistencias?${query.toString()}`);
}

/**
 * Guarda o actualiza el registro diario de asistencia (Frame lVoY0)
 */
export async function guardarAsistenciaDocente(
  cursoId: string,
  registros: { estudianteId: string; estado: 'Presente' | 'Tardanza' | 'Falta' | 'Justificada' }[]
): Promise<boolean> {
  if (USE_MOCKS) {
    await mockDelay(300);
    const mockBase = MOCK_ASISTENCIA_MAP[cursoId] || MOCK_ASISTENCIA_DOCENTE;
    registros.forEach(reg => {
      const est = mockBase.estudiantes.find(e => e.id === reg.estudianteId);
      if (est) est.estadoHoy = reg.estado;
    });
    return true;
  }
  // TODO(backend): Confirmar endpoint POST /docente/asistencias/guardar
  await fetchWithAuth('/docente/asistencias/guardar', {
    method: 'POST',
    body: JSON.stringify({ cursoId, registros, fecha: new Date().toISOString().slice(0, 10) })
  });
  return true;
}

/**
 * Obtiene la matriz de notas de estudiantes por curso (Frame K24L9)
 */
export async function getNotasCursoDocente(
  cursoId: string,
  mes?: string,
  periodo?: string
): Promise<NotasCursoDocente> {
  if (USE_MOCKS) {
    await mockDelay(250);
    const curso = MOCK_CURSOS_DOCENTE.find(c => c.id === cursoId);
    const mockBase = MOCK_NOTAS_MAP[cursoId] || MOCK_NOTAS_DOCENTE;
    return {
      ...mockBase,
      cursoId: curso?.id || cursoId,
      cursoNombre: curso?.nombre || mockBase.cursoNombre,
      grado: curso?.grado || mockBase.grado,
      mes: mes || 'Septiembre 2026',
      periodo: periodo || '3er Bimestre',
      estudiantes: mockBase.estudiantes.map(e => ({ ...e }))
    };
  }
  // TODO(backend): Confirmar endpoint GET /docente/notas?cursoId=:id&mes=:mes
  const query = new URLSearchParams({ cursoId });
  if (mes) query.set('mes', mes);
  if (periodo) query.set('periodo', periodo);
  return fetchWithAuth<NotasCursoDocente>(`/docente/notas?${query.toString()}`);
}

/**
 * Actualiza calificaciones de estudiantes de un curso (Frame K24L9)
 */
export async function guardarNotasDocente(
  cursoId: string,
  estudiantesNotas: Partial<NotasCursoDocente['estudiantes'][0]>[]
): Promise<boolean> {
  if (USE_MOCKS) {
    await mockDelay(300);
    const mockBase = MOCK_NOTAS_MAP[cursoId] || MOCK_NOTAS_DOCENTE;
    estudiantesNotas.forEach(nota => {
      const idx = mockBase.estudiantes.findIndex(e => e.estudianteId === nota.estudianteId);
      if (idx !== -1) {
        mockBase.estudiantes[idx] = {
          ...mockBase.estudiantes[idx],
          ...nota
        } as any;
      }
    });
    return true;
  }
  // TODO(backend): Confirmar endpoint PUT /docente/notas/actualizar
  await fetchWithAuth('/docente/notas/actualizar', {
    method: 'PUT',
    body: JSON.stringify({ cursoId, estudiantesNotas })
  });
  return true;
}

