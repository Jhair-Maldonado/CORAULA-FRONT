import { isAxiosError } from 'axios';
import httpClient from '@/services/httpClient';
import { contractErrorCode } from '@/services/admin/contractErrors';
import type { UsagePolicyAcceptanceResponse, UsagePolicyErrorCode, UsagePolicyStatusResponse } from '@/types/usagePolicyApi';

export const USAGE_POLICY_ACCEPTANCE_PATH = '/v1/me/usage-policy/acceptance';
export const USAGE_POLICY_STATUS_PATH = '/v1/me/usage-policy';
/** Largo máximo de la versión que acepta el backend. */
export const USAGE_POLICY_VERSION_MAX = 64;

/** Cada code del backend solo cuenta con su estado HTTP. 401 y 403 de permisos nunca llevan code. */
const USAGE_POLICY_CONTRACT_STATUSES = {
  USAGE_POLICY_VERSION_MISMATCH: [409],
} as const satisfies Record<UsagePolicyErrorCode, readonly number[]>;

/** Error de validación local: se lanza antes de tocar la red. */
export class UsagePolicyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsagePolicyValidationError';
  }
}

/** Código de contrato del error (solo el conocido y con su estado), o null. */
export function usagePolicyErrorCode(error: unknown): UsagePolicyErrorCode | null {
  return contractErrorCode(error, USAGE_POLICY_CONTRACT_STATUSES);
}

/** Estado HTTP del error, o null si no hubo respuesta (red, tiempo agotado, cancelación). */
export function usagePolicyHttpStatus(error: unknown): number | null {
  return isAxiosError(error) && error.response ? error.response.status : null;
}

/** El 403 es el del cambio obligatorio de contraseña, que atiende el escudo existente y no esta pantalla. */
export function isPasswordChangeRequiredError(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 403 && error.response.data?.code === 'PASSWORD_CHANGE_REQUIRED';
}

/**
 * Política de uso del personal (ADMINISTRADOR, DIRECTIVO y DOCENTE). El backend resuelve a la persona desde el JWT y no
 * expone el texto de la política: el estado llega en el login y en `GET /v1/me/usage-policy`, y el texto vive en el catálogo
 * local (`src/content/politicaUso.ts`). Desde BACK #203 el servidor además bloquea con 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED`
 * al personal sin aceptación. La interfaz decide con `useCan('usagePolicy.accept')`.
 */
export const usagePolicyService = {
  /**
   * GET /v1/me/usage-policy: versión vigente y si la persona ya la aceptó.
   * Responde 403 PASSWORD_CHANGE_REQUIRED con la contraseña pendiente y 403 sin código para apoderado y alumno.
   * @throws Error si el cuerpo no tiene la forma del contrato (currentVersion 1–64, accepted booleano, acceptedAt texto o null).
   */
  async getStatus(options: { signal?: AbortSignal } = {}): Promise<UsagePolicyStatusResponse> {
    const response = await httpClient.get<unknown>(USAGE_POLICY_STATUS_PATH, { signal: options.signal });
    const data = response.data as Partial<Record<keyof UsagePolicyStatusResponse, unknown>> | null | undefined;
    const valid = !!data && typeof data === 'object'
      && typeof data.currentVersion === 'string' && data.currentVersion.length >= 1 && data.currentVersion.length <= USAGE_POLICY_VERSION_MAX
      && typeof data.accepted === 'boolean'
      && (data.acceptedAt === null || typeof data.acceptedAt === 'string');
    if (!valid) throw new Error('Respuesta inválida de GET /v1/me/usage-policy.');
    return { currentVersion: data.currentVersion as string, accepted: data.accepted as boolean, acceptedAt: data.acceptedAt as string | null };
  },

  /**
   * POST /v1/me/usage-policy/acceptance con `{ version }`. Idempotente: repetir devuelve 200 con el `acceptedAt` original.
   * Valida sin red que la versión no esté vacía ni supere 64 caracteres.
   * @throws UsagePolicyValidationError si la versión no es válida.
   */
  async accept(version: string, signal?: AbortSignal): Promise<UsagePolicyAcceptanceResponse> {
    if (typeof version !== 'string' || version.length === 0 || version.length > USAGE_POLICY_VERSION_MAX) {
      throw new UsagePolicyValidationError('La versión de la política no es válida.');
    }
    const response = await httpClient.post<UsagePolicyAcceptanceResponse>(USAGE_POLICY_ACCEPTANCE_PATH, { version }, { signal });
    return response.data;
  },
};
