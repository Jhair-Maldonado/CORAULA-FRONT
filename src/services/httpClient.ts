import axios, { type AxiosAdapter } from 'axios';
import { API_BASE_URL, API_TIMEOUT } from '@/config/appConfig';
import { sha256Hex } from '@/utils/sha256';

export const PASSWORD_CHANGE_REQUIRED_EVENT = 'auth:password-change-required';
/** Evento del 403 USAGE_POLICY_ACCEPTANCE_REQUIRED (BACK #203): el personal debe aceptar la política antes de continuar. */
export const USAGE_POLICY_REQUIRED_EVENT = 'auth:usage-policy-required';

export const LOGIN_URL = '/v1/auth/login';
/** Cierre de sesión: su propio 401 no debe disparar la expulsión global (la sesión ya se está cerrando). */
export const LOGOUT_URL = '/v1/auth/logout';
/** Evento global que emite el 401 de una petición autenticada; `detail.code` es el código del backend, si lo hay. */
export const UNAUTHORIZED_EVENT = 'auth:unauthorized';

/**
 * Cliente HTTP estandarizado (Axios).
 * URL base y timeout según el modo de ejecución (src/config/appConfig.ts).
 */
const httpClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
  },
});

/** Marca del adaptador simulado: permite comprobar que fuera de MOCK no se instala. */
export const MOCK_ADAPTER_MARK = '__coraulaMockAdapter';

// Solo en MOCK. La condición usa acceso literal a NEXT_PUBLIC_*: Next la resuelve en el build y, fuera de MOCK,
// descarta la importación, así que los usuarios y datos de demostración no llegan al bundle.
if (
  process.env.NEXT_PUBLIC_APP_MODE === 'MOCK'
  || (!process.env.NEXT_PUBLIC_APP_MODE && process.env.NEXT_PUBLIC_USE_MOCKS === 'true')
) {
  const adapter: AxiosAdapter = async (config) => (await import('@/mocks/http/mockAdapter')).mockAdapter(config);
  httpClient.defaults.adapter = Object.assign(adapter, { [MOCK_ADAPTER_MARK]: true });
}

/**
 * Interceptor de Solicitudes (Request).
 * Adjunta el Bearer Token a todas las peticiones salientes si existe sesión.
 * Solo la petición de logout puede llevar un Authorization explícito (el token copiado, con el storage ya vacío).
 * El login se envía sin Bearer: el backend valida cualquier token recibido, incluso uno vencido o revocado.
 */
httpClient.interceptors.request.use((config) => {
  if (typeof window !== 'undefined' && config.url !== LOGIN_URL) {
    const token = localStorage.getItem('token');
    // SECURITY: el Authorization explícito se respeta ÚNICAMENTE en el logout. En cualquier otra petición el token sale siempre
    // del storage, así que ningún código puede inyectar o suplantar credenciales por esta vía.
    const explicitLogoutToken = config.url === LOGOUT_URL && !!config.headers?.Authorization;
    if (token && config.headers && !explicitLogoutToken) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
}, (error) => Promise.reject(error));

/**
 * Interceptor de Respuestas (Response).
 * Atrapa los errores HTTP de forma global antes de que lleguen a los servicios.
 */
httpClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined') {
      const status = error.response?.status;
      if (status === 401) {
        // Se omite la expulsión si el error proviene del propio intento de login (401 de credenciales erróneas),
        // asegurando que sólo se expulsa cuando falla un token válido previamente asignado.
        const hasAuthHeader = !!error.config?.headers?.Authorization;
        if (hasAuthHeader && error.config?.url !== LOGOUT_URL) {
          // SECURITY: solo viaja el `code`; el `message` del backend nunca llega a los oyentes.
          const code = error.response?.data?.code;
          window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { code: typeof code === 'string' ? code : undefined } }));
        }
      } else if (status === 403 && error.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
        // La sesión sigue vigente: solo se exige el cambio de contraseña antes de continuar.
        window.dispatchEvent(new CustomEvent(PASSWORD_CHANGE_REQUIRED_EVENT));
      } else if (status === 403 && error.response?.data?.code === 'USAGE_POLICY_ACCEPTANCE_REQUIRED') {
        // SECURITY: el servidor ya exige la aceptación. Solo viaja el evento (sin `message` ni el token); este cliente no navega:
        // AuthContext rehidrata el estado y UsagePolicyGate/AuthGuard redirigen.
        // El detalle lleva solo la huella (SHA-256) del token de la petición, para que el oyente descarte un 403 tardío de otra sesión.
        const authorization = error.config?.headers?.Authorization;
        const requestToken = typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
        if (requestToken) {
          window.dispatchEvent(new CustomEvent(USAGE_POLICY_REQUIRED_EVENT, { detail: { tokenHash: sha256Hex(requestToken) } }));
        }
      }
    }
    return Promise.reject(error);
  }
);

export default httpClient;
