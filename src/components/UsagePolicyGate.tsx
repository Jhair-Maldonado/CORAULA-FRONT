'use client';

import React, { useContext, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AuthContext } from '@/contexts/AuthContext';
import { GlobalLoader } from '@/components/GlobalLoader';
import { canWithSession } from '@/config/permissions';
import { USAGE_POLICY_ROUTE } from '@/utils/authRoutes';

/**
 * Escudo global de la aceptación obligatoria de la política de uso (FRONT #200, RFC-027).
 * Con la aceptación pendiente solo se renderiza /politica-de-uso. Si además falta cambiar la contraseña cede a
 * `PasswordChangeGate`, que va por fuera y tiene prioridad.
 * SECURITY: el bloqueo es solo de interfaz; el backend no exige la aceptación ni bloquea otras APIs.
 */
export const UsagePolicyGate = ({ children }: { children: React.ReactNode }) => {
  const router = useRouter();
  const pathname = usePathname();
  const authContext = useContext(AuthContext);

  const mustAccept =
    canWithSession(authContext, 'usagePolicy.accept') &&
    !!authContext?.usagePolicyPending &&
    authContext.passwordChangeRequired !== true &&
    pathname !== USAGE_POLICY_ROUTE;

  useEffect(() => {
    if (mustAccept) router.replace(USAGE_POLICY_ROUTE);
  }, [mustAccept, router]);

  if (mustAccept) {
    return <GlobalLoader />;
  }

  return <>{children}</>;
};
