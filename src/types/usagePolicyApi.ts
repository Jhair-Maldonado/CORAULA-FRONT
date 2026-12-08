/** Contrato de POST /api/v1/me/usage-policy/acceptance (backend, RFC-027). */

export interface UsagePolicyAcceptanceRequest {
  /** Versión que la persona leyó; no vacía y de 64 caracteres como máximo. */
  version: string;
}

export interface UsagePolicyAcceptanceResponse {
  version: string;
  /** Instant ISO-8601. Con una aceptación repetida el backend conserva el original (idempotente). */
  acceptedAt: string;
}

/** Códigos de error propios de la política; 401 y 403 de permisos nunca llevan `code`. */
export type UsagePolicyErrorCode = 'USAGE_POLICY_VERSION_MISMATCH';
