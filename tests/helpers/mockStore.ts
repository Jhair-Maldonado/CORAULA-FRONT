import { can } from '../../src/config/permissions';
import { MOCK_USERS } from '../../src/mocks/http/mockAuth';
import type { MockStore } from '../../src/mocks/http/fixtures/shared';

/**
 * Siembra la aceptación de la política de uso del personal simulado (FRONT #224). El mock devuelve 403
 * USAGE_POLICY_ACCEPTANCE_REQUIRED al personal sin aceptación, como el backend (BACK #203): las pruebas que no tratan
 * la política parten de una sesión que ya la aceptó.
 */
export function withUsagePolicyAccepted<T extends MockStore>(store: T): T {
  for (const [email, role] of Object.entries(MOCK_USERS)) {
    if (can(role, 'usagePolicy.accept')) store.usagePolicyAcceptances.set(email, '2026-12-08T15:00:00.000Z');
  }
  return store;
}
