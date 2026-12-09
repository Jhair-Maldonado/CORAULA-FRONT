import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import type { SaveTeacherAttendanceRequest, TeacherAttendanceMetricsResponse, TeacherAttendanceResponse } from '@/types/teacherAttendanceApi';

/** Parámetros locales no válidos: se lanza antes de tocar la red y se presenta como un 400. */
export class TeacherAttendanceValidationError extends Error {
  constructor() {
    super('Parámetros de asistencia no válidos.');
    this.name = 'TeacherAttendanceValidationError';
  }
}

export const teacherAttendanceService = {
  async getAttendance(sectionCourseId: number, date: string): Promise<TeacherAttendanceResponse> {
    return (await httpClient.get<TeacherAttendanceResponse>(`/v1/teacher/courses/${sectionCourseId}/attendance`, { params: { date } })).data;
  },
  async saveAttendance(sectionCourseId: number, scheduleId: number, date: string, request: SaveTeacherAttendanceRequest): Promise<void> {
    // GET after PUT is the authoritative source of persisted IDs and statuses.
    await httpClient.put<unknown>(`/v1/teacher/courses/${sectionCourseId}/attendance/${scheduleId}`, request, { params: { date } });
  },
  /**
   * Métricas de lecturas del lector de una sesión (FRONT #184): `GET /v1/teacher/section-courses/{id}/attendance/metrics?scheduleId=&date=`.
   * Ojo: la ruta usa `section-courses`, no `courses` como el resto de la asistencia del docente.
   */
  async getMetrics(sectionCourseId: number, scheduleId: number, date: string, signal?: AbortSignal): Promise<TeacherAttendanceMetricsResponse> {
    // SECURITY: los valores se interpolan en la ruta; se validan antes de construir la URL.
    const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
    if (!positive(sectionCourseId) || !positive(scheduleId) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new TeacherAttendanceValidationError();
    }
    return (await httpClient.get<TeacherAttendanceMetricsResponse>(`/v1/teacher/section-courses/${sectionCourseId}/attendance/metrics`, { params: { scheduleId, date }, signal })).data;
  },
};

/** Cómo se presenta un error de las métricas: la sesión no está abierta es informativo; lo demás es un error con «Reintentar». */
export type TeacherAttendanceMetricsFailure = { kind: 'closed' } | { kind: 'error'; message: string };

/**
 * Clasifica un error de las métricas. 409 ATTENDANCE_SESSION_CLOSED -> «sesión no abierta» (no es un error). 403 se decide por el estado;
 * 404 y red tienen texto propio. Nunca se usa el `message` del backend.
 */
export function teacherAttendanceMetricsFailure(error: unknown): TeacherAttendanceMetricsFailure {
  if (error instanceof TeacherAttendanceValidationError) return { kind: 'error', message: 'La fecha o la sesión no son válidas para consultar las lecturas.' };
  if (isAxiosError(error) && error.response) {
    const { status, data } = error.response;
    const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : undefined;
    if (status === 409 && code === 'ATTENDANCE_SESSION_CLOSED') return { kind: 'closed' };
    if (status === 401) return { kind: 'error', message: 'La sesión ha expirado. Vuelve a iniciar sesión.' };
    if (status === 403) return { kind: 'error', message: 'No tienes permiso para ver las lecturas de este curso.' };
    if (status === 404) return { kind: 'error', message: 'La sesión ya no está disponible para tu cuenta.' };
    if (status === 400) return { kind: 'error', message: 'La fecha o la sesión no son válidas para consultar las lecturas.' };
  } else if (isAxiosError(error)) {
    return { kind: 'error', message: 'No se pudo conectar con el servidor. Intenta nuevamente.' };
  }
  return { kind: 'error', message: 'No se pudieron cargar las lecturas del lector. Intenta nuevamente.' };
}

export function teacherAttendanceErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) return 'La sesión ha expirado. Vuelve a iniciar sesión.';
    if (status === 403) return 'No tienes permiso para registrar asistencia.';
    if (status === 404) return 'El curso o la sesión ya no está disponible para tu cuenta.';
    if (status === 409) return 'Conflicto al guardar la asistencia. Puede que los datos hayan cambiado.';
    if (status === 400 || status === 422) {
      const body: unknown = error.response?.data;
      if (body && typeof body === 'object') {
        const errorBody = body as { message?: string; code?: string };
        if (errorBody.code === 'ATTENDANCE_CONTINGENCY_CAUSE_REQUIRED') {
          return 'La causa de contingencia es obligatoria al registrar asistencia sin lector biométrico.';
        }
        if (errorBody.code === 'ATTENDANCE_REASON_REQUIRED') {
          return 'El motivo es obligatorio al registrar o corregir asistencia manualmente.';
        }
        if (typeof errorBody.message === 'string' && errorBody.message.trim()) {
          return errorBody.message;
        }
      }
      return 'Revisa la fecha y selecciona un estado para todos los estudiantes de la sesión.';
    }
    if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  }
  return 'No se pudo completar la solicitud. Intenta nuevamente.';
}

/**
 * Mensaje al CONSULTAR la asistencia (GET /v1/teacher/courses/{sc}/attendance?date=).
 * 400 → fecha fuera del periodo académico o no válida: texto propio, nunca el del servidor.
 */
export function teacherAttendanceLoadErrorMessage(error: unknown): string {
  if (isAxiosError(error) && error.response?.status === 400) {
    return 'La fecha elegida está fuera del periodo académico o no es válida. Elige otra fecha.';
  }
  return teacherAttendanceErrorMessage(error);
}

function conflictBody(error: unknown): { status: number | undefined; code: unknown; message: string } {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  const body: unknown = isAxiosError(error) ? error.response?.data : undefined;
  const record = body && typeof body === 'object' ? body as { code?: unknown; message?: unknown } : {};
  return { status, code: record.code, message: typeof record.message === 'string' ? record.message.trim() : '' };
}

/** El PUT fue rechazado (409 ATTENDANCE_JUSTIFICATION_APPROVED) porque una fila tiene la justificación aprobada. */
export function isJustificationApprovedConflict(error: unknown): boolean {
  const { status, code } = conflictBody(error);
  return status === 409 && code === 'ATTENDANCE_JUSTIFICATION_APPROVED';
}

/**
 * Mensaje al GUARDAR la asistencia (PUT /v1/teacher/courses/{sc}/attendance/{scheduleId}?date=).
 * 400 usa texto propio y nunca el mensaje del servidor.
 * 409 ATTENDANCE_JUSTIFICATION_APPROVED → la fila tiene una justificación aprobada y no se cambia: se muestra el
 * mensaje del backend si no viene vacío; si no, el texto propio. Otro 409 conserva el texto propio.
 * DECISION(FRONT #169): esto ajusta la regla de FRONT #158 («nunca el mensaje del servidor») solo para ese código,
 * porque el backend explica que la corrección la hace Dirección por contingencia.
 */
export function teacherAttendanceSaveErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const { status, code, message } = conflictBody(error);
    if (status === 409) {
      if (code === 'ATTENDANCE_JUSTIFICATION_APPROVED') {
        return message || 'Esta asistencia tiene una justificación aprobada y ya no se puede cambiar; solo Dirección puede corregirla.';
      }
      return 'Conflicto al guardar la asistencia. Puede que los datos hayan cambiado. Vuelve a consultar.';
    }
    if (status === 400 || status === 422) {
      if (code === 'ATTENDANCE_CONTINGENCY_CAUSE_REQUIRED' || code === 'ATTENDANCE_REASON_REQUIRED') return teacherAttendanceErrorMessage(error);
      return 'No se pudo guardar. Revisa la fecha, el motivo y que todos los estudiantes tengan un estado.';
    }
  }
  return teacherAttendanceErrorMessage(error);
}
