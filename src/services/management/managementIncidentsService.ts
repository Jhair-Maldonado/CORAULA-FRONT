import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { isRealDay } from '@/lib/limaClock';
import { parseIncident } from '@/services/teacher/teacherIncidentsService';
import { GRAVEDADES_INCIDENCIA } from '@/types/incidenciasApi';
import type { IncidenciaResponse, IncidenciasPage, ManagementIncidentsQuery } from '@/types/incidenciasApi';

const BASE = '/v1/management/incidents';

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class ManagementIncidentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManagementIncidentValidationError';
  }
}

/** Respuesta con forma distinta a la del contrato: se trata como un fallo genérico de la acción. */
function invalidResponse(): never {
  throw new Error('La respuesta de incidencias no pudo verificarse.');
}

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Valida sin red los filtros y devuelve solo los parámetros de la lista blanca del contrato
 * (`sectionId`, `studentId`, `severity`, `from`, `to`, `page`, `size`). Las fechas se envían tal cual (YYYY-MM-DD de Lima).
 * @throws ManagementIncidentValidationError si algún valor no cumple el contrato.
 */
function cleanQuery(query: ManagementIncidentsQuery): Required<Pick<ManagementIncidentsQuery, 'page' | 'size'>> & ManagementIncidentsQuery {
  const { sectionId, studentId, severity, from, to, page = 0, size = 20 } = query;
  if (sectionId !== undefined && !isPositiveInt(sectionId)) throw new ManagementIncidentValidationError('La sección elegida no es válida.');
  if (studentId !== undefined && !isPositiveInt(studentId)) throw new ManagementIncidentValidationError('El estudiante elegido no es válido.');
  if (severity !== undefined && !GRAVEDADES_INCIDENCIA.includes(severity)) throw new ManagementIncidentValidationError('La gravedad elegida no es válida.');
  if ((from !== undefined && !isRealDay(from)) || (to !== undefined && !isRealDay(to))) throw new ManagementIncidentValidationError('Indica fechas válidas.');
  if (from !== undefined && to !== undefined && from > to) throw new ManagementIncidentValidationError('La fecha "Hasta" no puede ser anterior a "Desde".');
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1 || size > 100) {
    throw new ManagementIncidentValidationError('La paginación solicitada no es válida.');
  }
  const out: Required<Pick<ManagementIncidentsQuery, 'page' | 'size'>> & ManagementIncidentsQuery = { page, size };
  if (sectionId !== undefined) out.sectionId = sectionId;
  if (studentId !== undefined) out.studentId = studentId;
  if (severity !== undefined) out.severity = severity;
  if (from !== undefined) out.from = from;
  if (to !== undefined) out.to = to;
  return out;
}

/**
 * Bandeja de incidencias de la Dirección (solo ADMINISTRADOR; FRONT #209). La autorización real es del backend;
 * la interfaz oculta lo que no corresponde con `useCan('incident.read')`.
 */
export const managementIncidentsService = {
  /**
   * Lista las incidencias, de la más reciente a la más antigua (`GET /v1/management/incidents`).
   * Valida los filtros sin red y verifica que la página recibida sea coherente con lo pedido.
   * @throws ManagementIncidentValidationError si los filtros no cumplen el contrato (sin llamar al servidor).
   */
  async list(query: ManagementIncidentsQuery = {}, signal?: AbortSignal): Promise<IncidenciasPage> {
    const params = cleanQuery(query);
    const response = await httpClient.get<unknown>(BASE, { params, signal });
    const body = response.data as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || !Array.isArray(body.content)) return invalidResponse();
    const { page, size, totalElements, totalPages } = body;
    if (page !== params.page || size !== params.size || !isCount(totalElements) || !isCount(totalPages) || body.content.length > params.size) return invalidResponse();
    const content = body.content.map(item => parseIncident(item));
    if (new Set(content.map(item => item.id)).size !== content.length) return invalidResponse();
    if ((params.severity && content.some(item => item.severity !== params.severity)) || (params.sectionId && content.some(item => item.sectionId !== params.sectionId))
      || (params.studentId && content.some(item => item.studentId !== params.studentId))) return invalidResponse();
    return { content, page: params.page, size: params.size, totalElements, totalPages };
  },

  /**
   * Detalle de una incidencia (`GET /v1/management/incidents/{id}`).
   * @throws ManagementIncidentValidationError si el id no es un entero positivo (sin llamar al servidor).
   */
  async detail(id: number, signal?: AbortSignal): Promise<IncidenciaResponse> {
    if (!isPositiveInt(id)) throw new ManagementIncidentValidationError('La incidencia solicitada no es válida.');
    const response = await httpClient.get<unknown>(`${BASE}/${id}`, { signal });
    return parseIncident(response.data, id);
  },
};

/** Estado HTTP de un error de red con respuesta; vacío si no es un error HTTP. */
export function managementIncidentHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Mensaje en español para el usuario. Nunca usa el `message` del backend. */
export function managementIncidentErrorMessage(error: unknown, action: 'list' | 'detail' = 'list'): string {
  if (error instanceof ManagementIncidentValidationError) return error.message;
  const fallback = action === 'list' ? 'No se pudieron cargar las incidencias. Intenta nuevamente.' : 'No se pudo cargar la incidencia. Intenta nuevamente.';
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  switch (error.response.status) {
    case 400: return action === 'list' ? 'Revisa los filtros: sección, gravedad y rango de fechas.' : 'La incidencia solicitada no es válida.';
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return 'No tienes permiso para consultar las incidencias.';
    case 404: return action === 'detail' ? 'La incidencia ya no está disponible.' : fallback;
    default: return fallback;
  }
}
