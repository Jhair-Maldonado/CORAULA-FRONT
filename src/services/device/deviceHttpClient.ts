import axios, { type AxiosAdapter } from 'axios';
import { API_BASE_URL, API_TIMEOUT } from '@/config/appConfig';
import { deviceTokenStore, DeviceTokenMissingError } from '@/services/device/deviceTokenStore';
import { MOCK_ADAPTER_MARK } from '@/services/httpClient';

/**
 * Cliente HTTP del canal del dispositivo (`/api/v1/devices/**`, FRONT #183).
 * SECURITY: instancia propia, sin los interceptores del cliente de usuario. Nunca envía `Authorization` (el backend ignora el JWT en
 * ese canal) ni `Idempotency-Key` (CORS no los admite), no envía cookies (`withCredentials: false`) y no emite
 * `auth:unauthorized` ni los eventos de contraseña o política: un 401 del lector no debe expulsar la sesión de otro usuario.
 * La única credencial es `X-Device-Token`, que sale siempre de `deviceTokenStore`.
 */
const deviceHttpClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT,
  withCredentials: false,
  headers: { 'Content-Type': 'application/json' },
});

// Solo en MOCK, con la misma condición literal que httpClient para que el adaptador simulado no entre al bundle de producción.
if (
  process.env.NEXT_PUBLIC_APP_MODE === 'MOCK'
  || (!process.env.NEXT_PUBLIC_APP_MODE && process.env.NEXT_PUBLIC_USE_MOCKS === 'true')
) {
  const adapter: AxiosAdapter = async (config) => (await import('@/mocks/http/mockAdapter')).mockAdapter(config);
  deviceHttpClient.defaults.adapter = Object.assign(adapter, { [MOCK_ADAPTER_MARK]: true });
}

deviceHttpClient.interceptors.request.use((config) => {
  const token = deviceTokenStore.current();
  if (!token) return Promise.reject(new DeviceTokenMissingError());
  config.headers.delete('Authorization');
  config.headers.delete('Idempotency-Key');
  config.headers.set('X-Device-Token', token);
  config.withCredentials = false;
  return config;
});

export default deviceHttpClient;
