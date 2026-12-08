'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { Comment01Icon } from 'hugeicons-react';
import { useCan } from '@/hooks/useCan';
import { ListaTerminos } from './component/listaTerminos';
import { ModalLecturaSupervisada, type SupervisionTarget } from './component/modalLecturaSupervisada';
import { TablaAlertas } from './component/tablaAlertas';
import { TablaReportes } from './component/tablaReportes';
import { focus } from './component/estilosMensajeria';

type Tab = 'reports' | 'alerts' | 'terms';

/**
 * Supervisión de la mensajería (FRONT #188, solo ADMINISTRADOR): reportes, alertas, términos filtrados y lectura supervisada.
 * Cada pestaña se monta solo mientras está abierta, así que al volver a ella se recarga con los datos vigentes. Sin el permiso
 * `messagingModeration.read` no se hace ninguna petición. Las acciones se condicionan por `messagingModeration.resolve`,
 * `messagingTerm.manage` y `conversation.supervise`.
 */
export default function VistaSupervisionMensajeria() {
  const canRead = useCan('messagingModeration.read');
  const canResolve = useCan('messagingModeration.resolve');
  const canManageTerms = useCan('messagingTerm.manage');
  const canSupervise = useCan('conversation.supervise');
  const [tab, setTab] = useState<Tab>('reports');
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [supervising, setSupervising] = useState<SupervisionTarget | null>(null);

  if (!canRead) {
    return (
      <div className="p-6">
        <p role="alert" className="rounded-xl border border-line bg-white p-4 text-sm font-semibold text-ink">No tienes acceso a la supervisión de mensajería.</p>
      </div>
    );
  }

  const tabs: ReadonlyArray<{ id: Tab; label: string }> = [
    { id: 'reports', label: 'Reportes' },
    { id: 'alerts', label: 'Alertas' },
    ...(canManageTerms ? [{ id: 'terms' as const, label: 'Términos' }] : []),
  ];
  const active = tabs.some(item => item.id === tab) ? tab : 'reports';

  // Patrón ARIA de pestañas con activación automática: ←/→ recorren (con vuelta), Inicio y Fin van a los extremos.
  const onTabKeyDown = (event: KeyboardEvent) => {
    const index = tabs.findIndex(item => item.id === active);
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[tabs[next].id]?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-ink">
          <Comment01Icon className="text-accent" size={24} aria-hidden="true" />
          Mensajería — Supervisión
        </h1>
        <p className="mt-0.5 text-xs text-muted">Revisa los mensajes reportados, los intentos bloqueados por el filtro y lee conversaciones con un motivo registrado.</p>
      </div>

      <div role="tablist" aria-label="Secciones de la supervisión" onKeyDown={onTabKeyDown} className="flex flex-wrap gap-2 border-b border-line pb-3">
        {tabs.map(item => (
          <button key={item.id} type="button" role="tab" id={`supervision-tab-${item.id}`} aria-selected={active === item.id} aria-controls="supervision-panel"
            tabIndex={active === item.id ? 0 : -1} ref={node => { tabRefs.current[item.id] = node; }}
            onClick={() => setTab(item.id)}
            className={`min-h-10 rounded-xl px-4 py-2 text-xs font-bold ${focus} ${active === item.id ? 'bg-accent text-white' : 'border border-line bg-white text-ink hover:bg-neutral'}`}>
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="supervision-panel" aria-labelledby={`supervision-tab-${active}`}>
        {active === 'reports' && <TablaReportes canRead={canRead} canResolve={canResolve} canSupervise={canSupervise} onSupervise={setSupervising} />}
        {active === 'alerts' && <TablaAlertas canRead={canRead} canResolve={canResolve} canSupervise={canSupervise} onSupervise={setSupervising} />}
        {active === 'terms' && <ListaTerminos canRead={canRead} canManage={canManageTerms} />}
      </div>

      {supervising && canSupervise && <ModalLecturaSupervisada target={supervising} onClose={() => setSupervising(null)} />}
    </div>
  );
}
