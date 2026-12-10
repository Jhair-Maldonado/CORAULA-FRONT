// Almacén de la credencial del lector (FRONT #183). Clave propia: no comparte nada con la sesión de usuario.

/** Clave de localStorage. El cierre de sesión de usuario no la toca y «Olvidar dispositivo» no toca la sesión de usuario. */
export const DEVICE_TOKEN_STORAGE_KEY = 'coraula.device';
/** Formato de `X-Device-Token` según el backend: 43 caracteres base64url sin relleno. */
export const DEVICE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const isDeviceTokenFormat = (value: unknown): value is string => typeof value === 'string' && DEVICE_TOKEN_PATTERN.test(value);

/** Error local: no hay credencial que enviar. Se clasifica como `unauthorized` sin salir a la red. */
export class DeviceTokenMissingError extends Error {
  constructor() {
    super('Sin credencial de dispositivo.');
    this.name = 'DeviceTokenMissingError';
  }
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Credencial en prueba: se usa en las peticiones pero aún no se guarda. */
let candidate: string | null = null;

/**
 * SECURITY: la credencial es un token portador sin caducidad. Vive solo en localStorage bajo `coraula.device` (D1 de FRONT #183),
 * se borra ante un 401 y con «Olvidar dispositivo», y nunca se escribe en URL, consola, mensajes de error ni eventos.
 * Un valor guardado con formato inválido se descarta al leerlo.
 */
export const deviceTokenStore = {
  /** Credencial guardada, o `null` si no hay o su formato no es válido. */
  get(): string | null {
    const store = storage();
    if (!store) return null;
    try {
      const value = store.getItem(DEVICE_TOKEN_STORAGE_KEY);
      if (value === null) return null;
      if (isDeviceTokenFormat(value)) return value;
      store.removeItem(DEVICE_TOKEN_STORAGE_KEY);
    } catch { /* almacenamiento bloqueado: sin credencial */ }
    return null;
  },

  /** Guarda la credencial. Devuelve `false` si el formato es inválido o el almacenamiento no está disponible. */
  set(token: string): boolean {
    const store = storage();
    if (!store || !isDeviceTokenFormat(token)) return false;
    try {
      store.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
      return true;
    } catch {
      return false;
    }
  },

  clear(): void {
    candidate = null;
    try { storage()?.removeItem(DEVICE_TOKEN_STORAGE_KEY); } catch { /* sin almacenamiento */ }
  },

  /**
   * Borra la credencial guardada solo si es la misma que llevó la petición que falló con 401 (carrera entre pestañas: otra pestaña
   * pudo activar un código nuevo mientras esta esperaba la respuesta). Devuelve `false` si hay un valor guardado distinto y no
   * se borró; si ya no había ninguno, devuelve `true`.
   */
  clearIfMatches(sentToken: string | null): boolean {
    candidate = null;
    const stored = this.get();
    if (stored !== null && stored !== sentToken) return false;
    this.clear();
    return true;
  },

  /** Credencial que usa el cliente HTTP: la que está en prueba o, si no hay, la guardada. */
  current(): string | null {
    return candidate ?? this.get();
  },

  /** Pone una credencial en prueba (D3: se valida con un latido antes de guardarla). Devuelve `false` si el formato es inválido. */
  tryCandidate(token: string): boolean {
    if (!isDeviceTokenFormat(token)) return false;
    candidate = token;
    return true;
  },

  /** Guarda la credencial en prueba. Devuelve `false` si no había o no se pudo guardar. */
  commitCandidate(): boolean {
    const token = candidate;
    candidate = null;
    return token !== null && this.set(token);
  },

  discardCandidate(): void {
    candidate = null;
  },
};
