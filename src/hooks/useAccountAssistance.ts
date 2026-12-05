'use client';

import { useCallback, useRef, useState } from 'react';
import {
  accountAssistanceErrorMessage, accountAssistanceReloads, accountAssistanceService, accountAssistanceSuccessMessage,
} from '@/services/admin/accountAssistanceService';
import type { AccountAssistanceKind } from '@/types/accountAssistanceApi';

/** Objetivo de la operación: `id` es el userId (unlock, reset) o el studentId (resend). */
export interface AccountAssistanceTarget {
  id: number;
  /** Motivo, para unlock y reset. */
  reason?: string;
  /** Correo de la cuenta, solo para el texto de éxito del restablecimiento. */
  email?: string;
}

export type AccountAssistanceOutcome =
  | { ok: true; message: string }
  | { ok: false; message: string; reload: boolean };

/**
 * Estado de una operación de asistencia de cuentas (desbloqueo, restablecimiento, reenvío). Un guard síncrono impide
 * el doble envío aunque el botón aún no se haya deshabilitado. La vista decide qué hacer con el resultado;
 * `run` devuelve `null` si ya había un envío en curso.
 */
export function useAccountAssistance() {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const clearError = useCallback(() => setError(''), []);

  const run = useCallback(async (kind: AccountAssistanceKind, target: AccountAssistanceTarget): Promise<AccountAssistanceOutcome | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      if (kind === 'unlock') await accountAssistanceService.unlock(target.id, target.reason ?? '');
      else if (kind === 'reset') await accountAssistanceService.resetPassword(target.id, target.reason ?? '');
      else await accountAssistanceService.resendStudentCredentials(target.id);
      return { ok: true, message: accountAssistanceSuccessMessage(kind, target.email) };
    } catch (failure) {
      const message = accountAssistanceErrorMessage(failure, kind);
      setError(message);
      return { ok: false, message, reload: accountAssistanceReloads(failure) };
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, clearError, run };
}
