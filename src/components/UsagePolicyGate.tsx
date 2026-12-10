'use client';

import React, { useContext, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AuthContext } from '@/contexts/AuthContext';
import { GlobalLoader } from '@/components/GlobalLoader';
import { canWithSession } from '@/config/permissions';
import { USAGE_POLICY_ROUTE, isDeviceRoute } from '@/utils/authRoutes';

/**
 * Escudo global de la aceptación obligatoria de la política de uso (FRONT #200, RFC-027).
 * Con la aceptación pendiente solo se renderiza /politica-de-uso. Si además falta cambiar la contraseña cede a
 * `PasswordChangeGate`, que va por fuera y tiene prioridad.
 * DECISION(#224): el bloqueo real es del servidor (BACK #203: 403 USAGE_POLICY_ACCEPTANCE_REQUIRED); este escudo es una capa más
 * de interfaz. El personal sin pendiente guardado ve el cargador hasta la primera respuesta de GET /v1/me/usage-policy (tope
 * API_TIMEOUT); si falla o vence, se usa el respaldo del almacenamiento local.
 * La pantalla del lector (/dispositivo, FRONT #183) queda fuera: no usa la sesión de usuario.
 */
export const UsagePolicyGate = ({ children }: { children: React.ReactNode }) => {
  const router = useRouter();
  const pathname = usePathname();
  const authContext = useContext(AuthContext);

  const mustAccept =
    canWithSession(authContext, 'usagePolicy.accept') &&
    !!authContext?.usagePolicyPending &&
    authContext.passwordChangeRequired !== true &&
    pathname !== USAGE_POLICY_ROUTE &&
    !isDeviceRoute(pathname);

  const checking =
    canWithSession(authContext, 'usagePolicy.accept') &&
    authContext?.usagePolicyChecking === true &&
    authContext.passwordChangeRequired !== true &&
    pathname !== USAGE_POLICY_ROUTE &&
    !isDeviceRoute(pathname);

  useEffect(() => {
    if (mustAccept) router.replace(USAGE_POLICY_ROUTE);
  }, [mustAccept, router]);

  if (mustAccept || checking) {
    return <GlobalLoader />;
  }

  return <>{children}</>;
};
