/** Contratos de la política de uso del personal (backend, RFC-027 y BACK #203). */

/** Contrato de POST /api/v1/me/usage-policy/acceptance. */

export interface UsagePolicyAcceptanceRequest {
  /** Versión que la persona leyó; no vacía y de 64 caracteres como máximo. */
  version: string;
}

export interface UsagePolicyAcceptanceResponse {
  version: string;
  /** Instant ISO-8601. Con una aceptación repetida el backend conserva el original (idempotente). */
  acceptedAt: string;
}

/** Contrato de GET /api/v1/me/usage-policy (backend, BACK #203): estado de la persona autenticada. */
export interface UsagePolicyStatusResponse {
  /** Versión vigente de la política (hoy «v1»). */
  currentVersion: string;
  /** La persona ya aceptó la versión vigente. */
  accepted: boolean;
  /** Instant ISO-8601 de la aceptación; null si `accepted` es false. */
  acceptedAt: string | null;
}

/** Códigos de error propios de la política; 401 y 403 de permisos nunca llevan `code`. */
export type UsagePolicyErrorCode = 'USAGE_POLICY_VERSION_MISMATCH';
