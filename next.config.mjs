import { assertAppModeEnv } from './src/config/buildGuard.mjs';

// Falla antes de compilar si el modo de ejecución no es válido (p. ej., producción en Vercel sin modo PRODUCTION).
assertAppModeEnv(process.env);

const nextConfig = {
  reactStrictMode: true,

  // Las pantallas de acceso por rol se retiraron: el inicio de sesión es /login y enruta por rol (FRONT #32, #170).
  // No son permanentes (307) para que los navegadores no cacheen el destino.
  async redirects() {
    return [
      { source: '/alumno/login', destination: '/login', permanent: false },
      { source: '/docente/login', destination: '/login', permanent: false },
    ];
  },

  // DECISION(#183, D7): cabeceras solo para la pantalla del lector (/dispositivo), que guarda una credencial portadora en el
  // navegador: sin caché, sin Referer, sin framing y sin cámara. Coordinado con FRONT #219 (cabeceras globales), que no debe
  // sobrescribirlas. `camera=()` se declara aquí porque el lector no usa cámara (D4: sin QR).
  async headers() {
    return [
      {
        source: '/dispositivo/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=()' },
        ],
      },
    ];
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
