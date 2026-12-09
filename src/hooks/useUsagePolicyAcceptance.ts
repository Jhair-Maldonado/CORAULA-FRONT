'use client';

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import { findPolicyDocument, toUsagePolicyErrorView, type UsagePolicyErrorView } from '@/adapters/usagePolicyAdapter';
import { POLITICA_USO, type CatalogoPolitica, type PoliticaDocumento } from '@/content/politicaUso';
import { usagePolicyService } from '@/services/usagePolicyService';

export interface UseUsagePolicyAcceptance {
  /** Versión pendiente (login o GET de estado), o null si no hay aceptación pendiente. Vacía si llegó el 403 y aún no se pudo consultar. */
  version: string | null;
  /** Documento de esa versión en el catálogo; null si no hay pendiente o la versión no tiene texto. */
  policy: PoliticaDocumento | null;
  accepted: boolean;
  setAccepted: (value: boolean) => void;
  submitting: boolean;
  error: UsagePolicyErrorView | null;
  /** Registra la aceptación. Devuelve true solo con el 200 del backend; ignora los envíos mientras hay uno en curso. */
  submit: () => Promise<boolean>;
  /** Vuelve a consultar la versión vigente (GET /v1/me/usage-policy); útil cuando la versión pendiente está vacía. */
  refresh: () => Promise<void>;
}

/**
 * Estado de la pantalla de aceptación de la política de uso. Sin casilla marcada o sin texto para la versión no llama al
 * servicio. Un `useRef` impide el doble envío: el estado de React llega tarde para dos clics seguidos. Si la sesión se cierra con el POST
 * en vuelo, `submit` devuelve false y no completa la política.
 * El catálogo es inyectable para las pruebas; por defecto es el de producción.
 */
export function useUsagePolicyAcceptance(catalog: CatalogoPolitica = POLITICA_USO): UseUsagePolicyAcceptance {
  const auth = useContext(AuthContext);
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<UsagePolicyErrorView | null>(null);
  const inFlightRef = useRef(false);
  // Estado actual de la sesión: el closure de `submit` queda viejo si el cierre de sesión ocurre con el POST en vuelo.
  const authRef = useRef(auth);
  useEffect(() => { authRef.current = auth; });

  const version = auth?.usagePolicyPending?.version ?? null;
  const policy = findPolicyDocument(version, catalog);
  const complete = auth?.completeUsagePolicy;
  const refreshAuth = auth?.refreshUsagePolicy;
  const refresh = useCallback(() => refreshAuth?.() ?? Promise.resolve(), [refreshAuth]);

  const submit = useCallback(async (): Promise<boolean> => {
    if (inFlightRef.current || !accepted || !policy || version === null || version === '') return false;
    inFlightRef.current = true;
    const initialToken = authRef.current?.token ?? null;
    setSubmitting(true);
    setError(null);
    try {
      await usagePolicyService.accept(version);
      // SECURITY: si la sesión se cerró mientras el POST estaba en vuelo, el 200 llega tarde: no se completa ni se navega.
      // Tampoco si el token cambió (otra pestaña inició sesión y dejó su propio pendiente): ese pendiente no es el que se aceptó.
      const current = authRef.current;
      if (current?.status !== 'authenticated' || current.loggingOut === true || current.token !== initialToken) return false;
      complete?.();
      return true;
    } catch (cause) {
      setError(toUsagePolicyErrorView(cause));
      return false;
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }, [accepted, policy, version, complete]);

  return { version, policy, accepted, setAccepted, submitting, error, submit, refresh };
}
