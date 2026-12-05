/** Contrato de GET/POST /api/v1/management/security-alerts (backend `SecurityAlertsController`, RFC-027). */

/** Tipos que emite el backend; un tipo nuevo llega como string y el adapter lo trata como desconocido. */
export type SecurityAlertTypeApi =
  | 'DIFFERENT_ACTIVE_SESSION'
  | 'NEW_DEVICE'
  | 'OUTSIDE_SCHOOL_HOURS'
  | 'ACCOUNT_LOCKED'
  | 'MASS_GRADES'
  | 'MASS_ATTENDANCE'
  | 'MASS_ACCOUNTS';

export type SecurityAlertStateApi = 'OPEN' | 'REVIEWED' | 'DISMISSED';

/** Estados admitidos al revisar una alerta abierta. */
export type SecurityAlertReviewStateApi = Exclude<SecurityAlertStateApi, 'OPEN'>;

/** Evidencia: `{ rule }` en las alertas de sesión o `{ count, threshold, windowMinutes }` en las masivas. */
export type SecurityAlertEvidenceApi = Record<string, unknown>;

export interface SecurityAlertResponse {
  id: number;
  type: SecurityAlertTypeApi | string;
  userId: number | null;
  evidence: SecurityAlertEvidenceApi | null;
  /** Instant ISO-8601. */
  createdAt: string;
  state: SecurityAlertStateApi | string;
  reviewedBy: number | null;
  reviewReason: string | null;
  reviewedAt: string | null;
}

export interface PagedSecurityAlertsResponse {
  content: SecurityAlertResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface SecurityAlertsListParams {
  /** Desde 0. */
  page?: number;
  /** De 1 a 100. */
  size?: number;
  state?: SecurityAlertStateApi;
  type?: SecurityAlertTypeApi;
  /** Entero positivo. */
  userId?: number;
  /** Instant ISO, inclusivo. */
  from?: string;
  /** Instant ISO, exclusivo; debe ser posterior a `from`. */
  to?: string;
}

export interface ReviewSecurityAlertRequest {
  state: SecurityAlertReviewStateApi;
  /** De 1 a 1000 caracteres tras recortar; el backend rechaza textos con forma de JWT. */
  reason: string;
}
