import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import { STUDENT_NO_ACCESS, STUDENT_NO_CONNECTION, STUDENT_SESSION_EXPIRED } from '@/services/student/studentErrors';
import { CLASS_MATERIALS_CONTRACT_STATUSES, parseClassMaterials, parseDownloadUrl, type ClassMaterialsErrorCode } from '@/lib/classMaterialsContract';
import type { ClassMaterial, MaterialDownloadUrl } from '@/types/teacherMaterialsApi';

// Backend #183 (StudentClassMaterialsController): lectura y descarga de los materiales de los cursos de la sección del
// alumno. Ninguna ruta lleva el id del alumno: el backend lo resuelve desde el JWT.
const base = (sectionCourseId: number) => `/v1/student/section-courses/${requestId(sectionCourseId)}/materials`;
function requestId(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('El curso o el material no son válidos.');
  return value;
}

/** Mensaje cuando el material, el archivo o el curso ya no están disponibles para el alumno. */
export const STUDENT_MATERIAL_UNAVAILABLE_MESSAGE = 'El material ya no está disponible. Se actualizó el listado.';

/**
 * Materiales de clase del alumno (`/v1/student/section-courses/{sectionCourseId}/materials`). Los fallos se lanzan sin
 * envolver (axios o error de contrato); quien llama los traduce con `studentMaterialsErrorMessage`.
 */
export const studentMaterialsService = {
  /**
   * `GET .../materials`: arreglo completo (sin paginación ni filtros), el más reciente primero. 404
   * `MATERIAL_CONTEXT_UNAVAILABLE` si el curso no es de la matrícula activa del alumno.
   */
  async list(sectionCourseId: number, signal?: AbortSignal): Promise<ClassMaterial[]> {
    const materials = parseClassMaterials((await httpClient.get<unknown>(base(sectionCourseId), { signal })).data, sectionCourseId);
    // DECISION(#52): el backend ya filtra (publishedOnly); defensa ante regresión.
    return materials.filter(m => m.status === 'PUBLICADO');
  },
  /**
   * `POST .../materials/{materialId}/download-url` (sin cuerpo): URL firmada de 300 s. Quien llama la usa de inmediato
   * (`deliverToPendingTab`); nunca se guarda, se muestra ni se registra. Cada descarga pide una URL nueva.
   */
  async downloadUrl(sectionCourseId: number, materialId: number): Promise<MaterialDownloadUrl> {
    return parseDownloadUrl((await httpClient.post<unknown>(`${base(sectionCourseId)}/${requestId(materialId)}/download-url`)).data);
  },
};

/** Código del contrato de materiales; solo cuenta si llega con uno de sus estados. */
export function studentMaterialsErrorCode(error: unknown): ClassMaterialsErrorCode | null {
  return contractErrorCode<ClassMaterialsErrorCode>(error, CLASS_MATERIALS_CONTRACT_STATUSES);
}

/** Tras estos fallos la lista ya no coincide con el servidor: hay que recargarla. */
export function studentMaterialsRequireReload(error: unknown): boolean {
  const code = studentMaterialsErrorCode(error);
  return code === 'MATERIAL_CONTEXT_UNAVAILABLE' || code === 'FILE_NOT_FOUND';
}

/** Mensaje propio en español; nunca repite el texto que envía el servidor. */
export function studentMaterialsErrorMessage(error: unknown, action: 'list' | 'download'): string {
  const generic = action === 'list' ? 'No se pudieron cargar los materiales. Intenta nuevamente.' : 'No se pudo descargar el material. Intenta nuevamente.';
  if (!isAxiosError(error)) return generic;
  const status = error.response?.status;
  if (status === undefined) return STUDENT_NO_CONNECTION;
  if (status === 401) return STUDENT_SESSION_EXPIRED;
  if (status === 403) return STUDENT_NO_ACCESS;
  const code = studentMaterialsErrorCode(error);
  if (code === 'FILE_STORAGE_UNAVAILABLE' || status === 503) return 'El almacenamiento de archivos no está disponible. Intenta más tarde.';
  if (code === 'MATERIAL_CONTEXT_UNAVAILABLE' || code === 'FILE_NOT_FOUND' || status === 404) {
    return action === 'download' ? STUDENT_MATERIAL_UNAVAILABLE_MESSAGE : 'Este curso ya no está disponible para ti.';
  }
  if (code === 'VALIDATION_ERROR') return 'El curso o el material no son válidos.';
  return generic;
}
