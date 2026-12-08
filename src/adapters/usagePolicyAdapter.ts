import { POLITICA_USO, type CatalogoPolitica, type PoliticaDocumento } from '@/content/politicaUso';
import {
  UsagePolicyValidationError,
  isPasswordChangeRequiredError,
  usagePolicyErrorCode,
  usagePolicyHttpStatus,
} from '@/services/usagePolicyService';

/**
 * Documento de la versión pedida, o null si el catálogo no la tiene. Solo claves propias: «constructor» o «__proto__»
 * no cuentan como versión.
 */
export function findPolicyDocument(version: string | null | undefined, catalog: CatalogoPolitica = POLITICA_USO): PoliticaDocumento | null {
  if (typeof version !== 'string' || !version || !Object.hasOwn(catalog, version)) return null;
  return catalog[version];
}

export type UsagePolicyErrorKind =
  | 'network'
  | 'server'
  | 'versionMismatch'
  | 'forbidden'
  | 'passwordChange'
  | 'unauthorized'
  | 'invalid'
  | 'unknown';

/** Cómo mostrar un error al aceptar. `message` nunca repite el texto del servidor. */
export interface UsagePolicyErrorView {
  kind: UsagePolicyErrorKind;
  /** Texto de pantalla; null cuando otro mecanismo atiende el caso (cambio de contraseña obligatorio). */
  message: string | null;
  /** Mostrar «Reintentar»: solo para fallos transitorios. */
  retry: boolean;
  /** Reintentar no sirve: queda únicamente «Cerrar sesión». */
  terminal: boolean;
}

/** Traduce un error de POST /v1/me/usage-policy/acceptance a lo que muestra la pantalla. */
export function toUsagePolicyErrorView(error: unknown): UsagePolicyErrorView {
  if (error instanceof UsagePolicyValidationError) {
    return { kind: 'invalid', message: 'La versión de la política no es válida. Cierra sesión e inténtalo de nuevo.', retry: false, terminal: true };
  }
  const status = usagePolicyHttpStatus(error);
  if (status === null) {
    return { kind: 'network', message: 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo nuevamente.', retry: true, terminal: false };
  }
  if (isPasswordChangeRequiredError(error)) {
    // El escudo del cambio obligatorio de contraseña ya redirige por el evento del cliente HTTP.
    return { kind: 'passwordChange', message: null, retry: false, terminal: true };
  }
  if (usagePolicyErrorCode(error) === 'USAGE_POLICY_VERSION_MISMATCH') {
    return { kind: 'versionMismatch', message: 'La política se actualizó. Vuelve a iniciar sesión para revisar la versión vigente.', retry: false, terminal: true };
  }
  if (status === 403) {
    return { kind: 'forbidden', message: 'Tu cuenta no puede aceptar la política. Comunícate con la Dirección.', retry: false, terminal: true };
  }
  if (status === 401) {
    return { kind: 'unauthorized', message: 'Tu sesión ya no es válida. Inicia sesión nuevamente.', retry: false, terminal: true };
  }
  if (status === 400) {
    return { kind: 'invalid', message: 'No se pudo registrar la aceptación. Cierra sesión e inténtalo de nuevo.', retry: false, terminal: true };
  }
  if (status >= 500) {
    return { kind: 'server', message: 'El servicio no está disponible en este momento. Inténtalo nuevamente.', retry: true, terminal: false };
  }
  return { kind: 'unknown', message: 'No se pudo registrar la aceptación. Inténtalo nuevamente.', retry: true, terminal: false };
}
