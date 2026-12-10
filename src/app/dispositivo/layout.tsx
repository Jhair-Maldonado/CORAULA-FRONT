import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// SECURITY: pantalla del lector, fuera de los portales. Sin indexar ni seguir enlaces. Las cabeceras de caché y de framing de esta
// ruta se fijan en next.config.mjs (D7).
export const metadata: Metadata = {
  title: 'Lector de asistencia | CORAULA',
  robots: { index: false, follow: false },
};

export default function DispositivoLayout({ children }: { children: ReactNode }) {
  return <main className="flex-1 w-full flex items-start sm:items-center justify-center p-4 sm:p-8">{children}</main>;
}
