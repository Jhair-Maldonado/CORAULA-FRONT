/**
 * Aviso de un solo uso que sobrevive a la recarga completa tras cerrar una sesión revocada (FRONT #186, RFC-027).
 * Módulo puro: solo guarda un tipo de una lista blanca en `sessionStorage`, nunca texto del backend.
 */

/** Tipos de aviso admitidos. `SESSION_REVOKED_STAFF` es para el personal y `SESSION_REVOKED` para apoderados y alumnos. */
export type AuthNoticeKind = 'SESSION_REVOKED_STAFF' | 'SESSION_REVOKED';

export const AUTH_NOTICE_KEY = 'coraula:auth-notice';

/** Textos que se muestran en los inicios de sesión; viven en el front y no dependen del mensaje del backend. */
export const AUTH_NOTICE_TEXT: Readonly<Record<AuthNoticeKind, string>> = {
  SESSION_REVOKED_STAFF: 'Tu sesión se cerró porque iniciaste sesión en otro dispositivo.',
  SESSION_REVOKED: 'Tu sesión se cerró. Vuelve a iniciar sesión.',
};

const isKind = (value: unknown): value is AuthNoticeKind =>
  typeof value === 'string' && Object.hasOwn(AUTH_NOTICE_TEXT, value);

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Guarda el aviso para el siguiente inicio de sesión. Ignora tipos fuera de la lista blanca y fallos de almacenamiento. */
export function setAuthNotice(kind: AuthNoticeKind): void {
  if (!isKind(kind)) return;
  try {
    storage()?.setItem(AUTH_NOTICE_KEY, kind);
  } catch {
    // Sin almacenamiento disponible: el aviso es solo informativo.
  }
}

/** Devuelve el aviso pendiente y lo borra (un solo uso). Un valor ajeno a la lista blanca se descarta. */
export function consumeAuthNotice(): AuthNoticeKind | null {
  try {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(AUTH_NOTICE_KEY);
    store.removeItem(AUTH_NOTICE_KEY);
    return isKind(value) ? value : null;
  } catch {
    return null;
  }
}
