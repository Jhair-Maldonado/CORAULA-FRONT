'use client';

import React, { useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Logout01Icon } from 'hugeicons-react';
import { AuthContext } from '@/contexts/AuthContext';
import { GlobalLoader } from '@/components/GlobalLoader';
import { useCan } from '@/hooks/useCan';
import { useUsagePolicyAcceptance } from '@/hooks/useUsagePolicyAcceptance';
import { POLITICA_USO, type CatalogoPolitica } from '@/content/politicaUso';
import { STAFF_LOGIN_ROUTE, portalPathForRole } from '@/utils/authRoutes';

interface AceptacionPoliticaProps {
  /** Catálogo de documentos; por defecto el de producción. Las pruebas inyectan uno propio. */
  catalog?: CatalogoPolitica;
}

const cardClass = 'w-full max-w-[640px] bg-white p-7 sm:p-8 rounded-2xl border border-line/70 shadow-xl shadow-ink/5 flex flex-col';
const pageClass = 'min-h-screen w-full bg-canvas flex items-center justify-center px-4 py-10 font-sans';

/**
 * Pantalla obligatoria de aceptación de la política de uso del personal (FRONT #200, RFC-027).
 * DECISION(#200): no se obliga a recorrer el texto hasta el final; basta con marcar «He leído y acepto».
 * DECISION(#224): el bloqueo real es del servidor (BACK #203); esta pantalla es la capa de interfaz. Si el 403 llegó y la
 * versión vigente aún no se pudo consultar (pendiente sin versión), se ofrece «Reintentar» en lugar de un error bloqueante.
 */
export default function AceptacionPolitica({ catalog = POLITICA_USO }: AceptacionPoliticaProps) {
  const router = useRouter();
  const authContext = useContext(AuthContext);
  const canAccept = useCan('usagePolicy.accept');
  const { version, policy, accepted, setAccepted, submitting, error, submit, refresh } = useUsagePolicyAcceptance(catalog);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const navigatedRef = useRef(false);
  const mountedRef = useRef(true);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const status = authContext?.status;
  const loggingOut = authContext?.loggingOut === true;
  const pending = !!authContext?.usagePolicyPending && canAccept;
  const checking = authContext?.usagePolicyChecking === true && canAccept;
  const portal = portalPathForRole(authContext?.role ?? null);

  useEffect(() => {
    // Con un cierre voluntario en curso, `logout()` ya navega a `/`: una segunda navegación lo pisaría.
    if (loggingOut || navigatedRef.current) return;
    if (status === 'unauthenticated') {
      navigatedRef.current = true;
      router.replace(STAFF_LOGIN_ROUTE);
    } else if (status === 'authenticated' && !pending && !checking) {
      // Sin aceptación pendiente (apoderado, alumno o ya aceptada) esta pantalla no corresponde.
      navigatedRef.current = true;
      router.replace(portal);
    }
  }, [status, pending, checking, loggingOut, portal, router]);

  const ready = status === 'authenticated' && pending;
  useEffect(() => {
    if (ready) headingRef.current?.focus();
  }, [ready]);

  if (!authContext || !ready) {
    return <GlobalLoader />;
  }

  const logoutButton = (
    <button
      type="button"
      onClick={() => authContext.logout()}
      disabled={loggingOut || submitting}
      className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted hover:text-ink cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
    >
      <Logout01Icon size={14} />
      Cerrar sesión
    </button>
  );

  const fetching = authContext.usagePolicyFetching === true;

  const retry = async () => {
    setRetrying(true);
    try {
      await refresh();
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  };

  // R6: mientras la primera consulta sigue en vuelo no se muestra un error que aún no ocurrió.
  if (version === '' && fetching && !retrying) {
    return <GlobalLoader />;
  }

  if (version === '') {
    const busy = retrying || fetching;
    return (
      <main className={pageClass}>
        <div className={cardClass}>
          <span className="text-[11px] font-bold tracking-widest uppercase text-accent">CORAULA</span>
          <h1 ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-ink tracking-tight mt-2 outline-none">Política de uso</h1>
          <div role="alert" className="mt-4 text-center bg-red-50 text-red-600 text-xs py-2 px-3 rounded-xl border border-red-100 font-medium">
            No se pudo consultar la política de uso vigente. Inténtalo nuevamente.
            <button
              type="button"
              onClick={() => { void retry(); }}
              disabled={busy}
              aria-busy={busy}
              className="ml-2 underline font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? 'Consultando…' : 'Reintentar'}
            </button>
          </div>
          <div className="mt-5 flex justify-end">{logoutButton}</div>
        </div>
      </main>
    );
  }

  if (!policy || version === null) {
    return (
      <main className={pageClass}>
        <div className={cardClass}>
          <span className="text-[11px] font-bold tracking-widest uppercase text-accent">CORAULA</span>
          <h1 ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-ink tracking-tight mt-2 outline-none">Política de uso</h1>
          <div role="alert" className="mt-4 text-center bg-red-50 text-red-600 text-xs py-2 px-3 rounded-xl border border-red-100 font-medium">
            No se pudo mostrar la política de uso vigente. Cierra sesión e inténtalo más tarde o comunícate con la Dirección.
          </div>
          <div className="mt-5 flex justify-end">{logoutButton}</div>
        </div>
      </main>
    );
  }

  const accept = async () => {
    if (await submit() && !navigatedRef.current) {
      navigatedRef.current = true;
      router.replace(portal);
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void accept();
  };

  const blocked = error?.terminal === true;

  return (
    <main className={pageClass}>
      <div className={cardClass}>
        <div className="mb-5">
          <span className="text-[11px] font-bold tracking-widest uppercase text-accent">CORAULA</span>
          <h1 ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-ink tracking-tight mt-2 outline-none">Política de uso</h1>
          <p className="text-[12.5px] text-muted font-medium mt-1">
            Para continuar, lee la política de uso y acéptala.
          </p>
        </div>

        <div
          role="region"
          tabIndex={0}
          aria-labelledby="politica-titulo"
          className="max-h-[45vh] overflow-y-auto rounded-xl border border-line/80 bg-neutral/30 p-4 focus:outline-none focus-visible:ring-3 focus-visible:ring-accent/20"
        >
          <h2 id="politica-titulo" className="text-[15px] font-bold text-ink">{policy.titulo}</h2>
          <p className="mt-1 text-[12px] font-medium text-muted">{policy.subtitulo}</p>
          {policy.secciones.map((seccion, i) => (
            <section key={i} className="mt-4">
              <h3 className="text-[13px] font-bold text-ink">{seccion.titulo}</h3>
              {seccion.bloques.map((bloque, j) =>
                bloque.tipo === 'parrafo' ? (
                  <p key={j} className="mt-1.5 text-[12.5px] leading-relaxed text-ink/90">{bloque.texto}</p>
                ) : (
                  <ul key={j} className="mt-1.5 list-disc pl-5 text-[12.5px] leading-relaxed text-ink/90">
                    {bloque.items.map((item, k) => <li key={k}>{item}</li>)}
                  </ul>
                ),
              )}
            </section>
          ))}
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 flex flex-col gap-3.5">
          <div className="flex items-start gap-2.5">
            <input
              id="politica-acepto"
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              disabled={submitting || blocked}
              aria-describedby="politica-acepto-ayuda"
              className="mt-0.5 h-4 w-4 accent-accent cursor-pointer"
            />
            <div className="flex flex-col">
              <label htmlFor="politica-acepto" className="text-[13px] font-semibold text-ink cursor-pointer">He leído y acepto</label>
              <p id="politica-acepto-ayuda" className="text-[11.5px] text-muted">
                Debes aceptar la política para continuar en CORAULA.
              </p>
            </div>
          </div>

          {error?.message && (
            <div role="alert" className="text-center bg-red-50 text-red-600 text-xs py-2 px-3 rounded-xl border border-red-100 font-medium">
              {error.message}
              {error.retry && (
                <button
                  type="button"
                  onClick={() => { void accept(); }}
                  disabled={submitting}
                  className="ml-2 underline font-semibold cursor-pointer disabled:opacity-60"
                >
                  Reintentar
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!accepted || submitting || blocked}
            className="w-full py-2.5 rounded-xl bg-accent text-white font-bold text-[13px] tracking-wide hover:bg-accent/90 transition-all shadow-md shadow-accent/20 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {submitting ? 'Registrando…' : 'Aceptar y continuar'}
          </button>
        </form>

        <div className="mt-5 flex justify-end">{logoutButton}</div>
      </div>
    </main>
  );
}
