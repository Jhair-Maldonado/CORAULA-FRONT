import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import type {
  PagedSecurityAlertsResponse,
  ReviewSecurityAlertRequest,
  SecurityAlertResponse,
  SecurityAlertsListParams,
} from '@/types/securityAlertsApi';

const BASE = '/v1/management/security-alerts';
export const REVIEW_REASON_MAX = 1000;

/** Error de validación local: se lanza antes de tocar la red y su mensaje ya es apto para mostrar. */
export class SecurityAlertValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityAlertValidationError';
  }
}

const REVIEW_STATES: readonly string[] = ['REVIEWED', 'DISMISSED'];
const LIST_STATES: readonly string[] = ['OPEN', 'REVIEWED', 'DISMISSED'];
/** Misma forma que el backend rechaza en el motivo (SecurityAlertsService.review): un JWT pegado por error. */
const JWT_LIKE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;
const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/** Copia solo los campos permitidos del filtro, descartando los vacíos o inválidos. */
function cleanParams(params: SecurityAlertsListParams): SecurityAlertsListParams {
  const out: SecurityAlertsListParams = {};
  if (typeof params.page === 'number' && Number.isSafeInteger(params.page) && params.page >= 0) out.page = params.page;
  if (typeof params.size === 'number' && Number.isSafeInteger(params.size) && params.size >= 1 && params.size <= 100) out.size = params.size;
  if (params.state && LIST_STATES.includes(params.state)) out.state = params.state;
  if (params.type && /^[A-Z_]{1,40}$/.test(params.type)) out.type = params.type;
  if (isPositiveInt(params.userId)) out.userId = params.userId;
  if (params.from) out.from = params.from;
  if (params.to) out.to = params.to;
  return out;
}

/**
 * Alertas de seguridad (solo ADMINISTRADOR). La autorización real es del backend; la interfaz oculta lo que no corresponde con `useCan`.
 */
export const securityAlertsService = {
  /** Lista las alertas, de la más reciente a la más antigua. Envía solo los parámetros de la lista blanca. */
  async list(params: SecurityAlertsListParams, signal?: AbortSignal): Promise<PagedSecurityAlertsResponse> {
    return (await httpClient.get<PagedSecurityAlertsResponse>(BASE, { params: cleanParams(params), signal })).data;
  },

  /**
   * Registra la revisión de una alerta abierta (irreversible). Valida sin red el id (entero positivo), el estado y el motivo
   * (1 a 1000 caracteres tras recortar) y envía únicamente `{ state, reason }`.
   * @throws SecurityAlertValidationError si algún dato no cumple.
   */
  async review(id: number, body: ReviewSecurityAlertRequest): Promise<SecurityAlertResponse> {
    if (!isPositiveInt(id)) throw new SecurityAlertValidationError('La alerta no es válida.');
    if (!REVIEW_STATES.includes(body?.state)) throw new SecurityAlertValidationError('Elige cómo registrar la revisión.');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 1 || reason.length > REVIEW_REASON_MAX) {
      throw new SecurityAlertValidationError(`El motivo debe tener entre 1 y ${REVIEW_REASON_MAX} caracteres.`);
    }
    if (JWT_LIKE.test(reason)) throw new SecurityAlertValidationError('El motivo no puede contener tokens de acceso.');
    return (await httpClient.post<SecurityAlertResponse>(`${BASE}/${id}/review`, { state: body.state, reason })).data;
  },
};

/** Estado HTTP de un error de red con respuesta; vacío si no es un error HTTP. */
export function securityAlertHttpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Mensaje en español para el usuario. Nunca usa el `message` del backend. */
export function securityAlertErrorMessage(error: unknown, action: 'list' | 'review' = 'list'): string {
  if (error instanceof SecurityAlertValidationError) return error.message;
  const fallback = action === 'list' ? 'No se pudieron cargar las alertas. Intenta nuevamente.' : 'No se pudo guardar la revisión. Intenta nuevamente.';
  if (!isAxiosError(error)) return fallback;
  if (!error.response) return 'No se pudo conectar con el servidor. Intenta nuevamente.';
  switch (error.response.status) {
    case 400: return action === 'list' ? 'Revisa los filtros e intenta nuevamente.' : 'Revisa el motivo y el estado de la revisión.';
    case 401: return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    case 403: return action === 'list' ? 'No tienes permiso para consultar alertas de seguridad.' : 'No tienes permiso para revisar alertas de seguridad.';
    case 404: return 'La alerta ya no está disponible.';
    case 409: return 'Otra persona ya revisó esta alerta.';
    default: return fallback;
  }
}
