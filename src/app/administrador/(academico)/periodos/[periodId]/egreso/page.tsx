import Link from 'next/link';
import VistaEgreso from '@/../feature/admin/vistas/(academico)/periodos/egreso/vistaEgreso';

// En Next 16 `params` es una promesa: se espera aquí, en el Server Component, y a la vista solo llega el id ya validado.
export default async function EgresoPage({ params }: { params: Promise<{ periodId: string }> }) {
  const { periodId } = await params;
  const id = /^[1-9]\d{0,15}$/.test(periodId) ? Number(periodId) : null;
  if (id === null || !Number.isSafeInteger(id)) {
    return <div className="w-full min-h-full bg-canvas p-6 md:p-8 font-sans flex flex-col gap-4">
      <p role="alert" className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">El periodo académico indicado no es válido.</p>
      <div><Link href="/administrador/periodos" className="min-h-10 px-3 py-2 rounded-xl border border-line text-xs font-bold bg-white text-ink hover:bg-neutral">Volver a periodos</Link></div>
    </div>;
  }
  return <VistaEgreso periodId={id} />;
}
