import httpClient, { LOGIN_URL, LOGOUT_URL } from './httpClient';
import { BackendRole } from '@/types';

export interface LoginResponse {
  token: string;
  tokenType: string;
  role: BackendRole;
  passwordChangeRequired: boolean;
}

/** Respuesta de POST /v1/auth/change-password: mismos campos del login, con un token nuevo. */
export type ChangePasswordResponse = LoginResponse;

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/** Tiempo máximo de espera del cierre de sesión en el backend; vencido, el cierre local continúa igual. */
export const LOGOUT_TIMEOUT_MS = 5000;

export const CHANGE_PASSWORD_PATH = '/v1/auth/change-password';

/**
 * Servicio exclusivo para operaciones de autenticación.
 * Consume `httpClient` heredando sus interceptores de seguridad.
 */
export const authService = {
  /**
   * Autentica un usuario contra el backend y retorna credenciales y rol.
   * En caso de éxito, el JWT debe almacenarse globalmente usando AuthContext.
   */
  async login(correo: string, contrasenia: string): Promise<LoginResponse> {
    const response = await httpClient.post<LoginResponse>(LOGIN_URL, {
      email: correo,
      password: contrasenia,
    });
    return response.data;
  },

  /**
   * Cambia la contraseña de la cuenta autenticada. El token devuelto reemplaza al anterior,
   * que queda revocado en el backend. Las contraseñas se envían sin recortar.
   */
  async changePassword(request: ChangePasswordRequest): Promise<ChangePasswordResponse> {
    const response = await httpClient.post<ChangePasswordResponse>(CHANGE_PASSWORD_PATH, request);
    return response.data;
  },

  /**
   * Revoca en el backend la sesión actual (POST /v1/auth/logout, 204 sin cuerpo; solo invalida el token en uso).
   * `token` es el JWT a revocar, copiado antes de limpiar el storage: viaja en una cabecera Authorization explícita, que el
   * interceptor respeta. Con el adaptador real usa `fetch` con `keepalive` para que la petición sobreviva a la recarga de la página;
   * con el adaptador simulado o el de las pruebas conserva el de `httpClient`. El 401 de esta petición no emite `auth:unauthorized`.
   */
  async logout(token?: string, signal?: AbortSignal): Promise<void> {
    const realAdapter = Array.isArray(httpClient.defaults.adapter);
    await httpClient.post(LOGOUT_URL, undefined, {
      timeout: LOGOUT_TIMEOUT_MS,
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      ...(realAdapter ? { adapter: 'fetch' as const, fetchOptions: { keepalive: true } } : {}),
    });
  },
};
