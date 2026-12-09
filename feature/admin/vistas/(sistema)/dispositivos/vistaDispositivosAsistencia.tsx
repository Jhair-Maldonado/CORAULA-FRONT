'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckmarkCircle02Icon, Clock01Icon, RefreshIcon, SmartPhone01Icon, WifiDisconnected01Icon } from 'hugeicons-react';
import { useCan } from '@/hooks/useCan';
import { useAttendanceDevices } from '@/hooks/useAttendanceDevices';
import { activeDevicesInSection, type AttendanceDeviceRow } from '@/adapters/attendanceDevicesAdapter';
import { DEVICE_NAME_MAX } from '@/services/admin/attendanceDevicesService';
import { DialogoDispositivo } from './DialogoDispositivo';
import { button, ErrorNotice, input, primaryButton } from './estilosDispositivos';

const COLUMNS = ['Nombre', 'Sección', 'Estado', 'Conexión', 'Último latido', 'Emparejado el', 'Revocado el', 'Acción'] as const;
const COPY_FAILED = 'No se pudo copiar. Selecciona el texto del código y cópialo manualmente.';

/**
 * Dispositivos de asistencia de la Dirección (FRONT #184): lista, emparejamiento y revocación. Solo ADMINISTRADOR
 * (`attendanceDevice.manage`); sin permiso no se consulta nada. Sin sondeo: «Actualizar» vuelve a consultar.
 */
export default function VistaDispositivosAsistencia() {
  const canManage = useCan('attendanceDevice.manage');
  const devices = useAttendanceDevices(canManage);
  const [pairing, setPairing] = useState(false);
  const [revoking, setRevoking] = useState<AttendanceDeviceRow | null>(null);
  // SECURITY: el código de un solo uso vive únicamente en este estado; nunca en storage, URL, caché ni consola.
  const refreshButton = useRef<HTMLButtonElement>(null);
  const [revokedCount, setRevokedCount] = useState(0);
  const [issued, setIssued] = useState<{ token: string; deviceName: string } | null>(null);

  // Tras revocar, el botón de la fila desaparece: el foco pasa a «Actualizar» en lugar de caer en <body>. El efecto corre después de
  // que el diálogo se desmonte (y devuelva el foco a un elemento que ya no existe).
  useEffect(() => { if (revokedCount > 0) refreshButton.current?.focus(); }, [revokedCount]);

  if (!canManage) {
    return <div role="alert" className="p-4 border border-line rounded-xl bg-white text-ink text-xs">No tienes permiso para gestionar los dispositivos de asistencia.</div>;
  }

  const { rows } = devices;

  return <div className="flex flex-col gap-6">
    <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-line shadow-xs">
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0"><SmartPhone01Icon size={20} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-ink break-words">Dispositivos de asistencia</h1>
          <p className="text-xs text-muted mt-0.5">Lectores emparejados por sección. Un dispositivo revocado deja de registrar lecturas.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 shrink-0">
        <button ref={refreshButton} id="refresh-devices" type="button" onClick={devices.reload} disabled={devices.loading} className={`${button} flex items-center gap-2 bg-white`}><RefreshIcon size={16} aria-hidden="true" />Actualizar</button>
        <button type="button" onClick={() => setPairing(true)} disabled={devices.sectionOptions.length === 0} className={primaryButton}>Emparejar dispositivo</button>
      </div>
    </header>

    {devices.sectionsNotice && <p role="status" className="p-3 bg-white border border-warning-ink/30 text-warning-ink rounded-xl text-xs font-medium">{devices.sectionsNotice}</p>}
    {devices.initialLoading && <p role="status" className="flex items-center gap-2 p-4 bg-white rounded-xl border border-line text-xs text-muted"><Clock01Icon size={18} aria-hidden="true" className="text-accent" />Cargando dispositivos...</p>}
    {devices.error && (devices.forbidden
      ? <div role="alert" className="p-4 border border-line rounded-xl bg-white text-ink text-xs">{devices.error}</div>
      : <ErrorNotice message={devices.error} retry={devices.reload} />)}
    {!devices.error && rows && (rows.length === 0
      ? <div role="status" className="p-8 text-center bg-white border border-dashed border-line rounded-xl">
        <p className="text-sm font-bold">Aún no hay dispositivos emparejados.</p>
        <p className="text-xs text-muted mt-2">Usa «Emparejar dispositivo» para vincular el primer lector con una sección.</p>
      </div>
      : <div aria-busy={devices.loading} className="min-w-0 overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
        <table className="w-full min-w-[1000px] text-xs text-left">
          <caption className="sr-only">Dispositivos de asistencia</caption>
          <thead className="bg-neutral/40 text-muted"><tr>{COLUMNS.map(label => <th key={label} scope="col" className="px-4 py-3 font-bold">{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-t border-line hover:bg-canvas/50 align-top">
            <th scope="row" className="px-4 py-3 font-semibold text-ink break-words max-w-48">{row.name}</th>
            <td className="px-4 py-3 break-words max-w-56">{row.sectionLabel}</td>
            <td className="px-4 py-3"><span className={`inline-block border rounded-lg px-2 py-1 font-semibold ${row.isActive ? 'bg-success text-success-ink border-success-ink/30' : 'bg-neutral/40 text-muted border-line'}`}>{row.stateLabel}</span></td>
            <td className="px-4 py-3 whitespace-nowrap">{row.connectionLabel === '—' ? <span className="text-muted">—</span>
              : row.connectionLabel === 'Pendiente de activar' ? <span className="inline-flex items-center gap-1.5 font-semibold text-muted"><Clock01Icon size={14} aria-hidden="true" />{row.connectionLabel}</span>
              : <span className={`inline-flex items-center gap-1.5 font-semibold ${row.online ? 'text-success-ink' : 'text-warning-ink'}`}>
                {row.online ? <CheckmarkCircle02Icon size={14} aria-hidden="true" /> : <WifiDisconnected01Icon size={14} aria-hidden="true" />}{row.connectionLabel}</span>}</td>
            <td className="px-4 py-3 whitespace-nowrap text-muted">{row.lastHeartbeatLabel}</td>
            <td className="px-4 py-3 whitespace-nowrap">{row.pairedAtLabel}</td>
            <td className="px-4 py-3 whitespace-nowrap text-muted">{row.revokedAtLabel}</td>
            <td className="px-4 py-3">{row.isActive && <button type="button" aria-label={`Revocar dispositivo ${row.name}`} onClick={() => setRevoking(row)} className={`${button} text-accent whitespace-nowrap`}>Revocar</button>}</td>
          </tr>)}</tbody>
        </table>
      </div>)}

    {pairing && <PairDialog sections={devices.sectionOptions} rows={rows ?? []} pair={devices.pair}
      onClose={() => setPairing(false)} onIssued={token => { setPairing(false); setIssued(token); }} />}
    {issued && <TokenDialog token={issued.token} deviceName={issued.deviceName} onClose={() => setIssued(null)} />}
    {revoking && <RevokeDialog device={revoking} revoke={devices.revoke} onClose={() => setRevoking(null)} onRevoked={() => setRevokedCount(n => n + 1)} />}
  </div>;
}

function PairDialog({ sections, rows, pair, onClose, onIssued }: {
  sections: Array<{ value: number; label: string }>; rows: readonly AttendanceDeviceRow[];
  pair: (sectionId: number, name: string) => Promise<{ ok: true; token: string; deviceName: string } | { ok: false; message: string }>;
  onClose: () => void; onIssued: (issued: { token: string; deviceName: string }) => void;
}) {
  const sending = useRef(false);
  const [sectionId, setSectionId] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const selected = Number(sectionId);
  const activeInSection = sectionId ? activeDevicesInSection(rows, selected) : 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setSubmitting(true);
    setMessage(null);
    try {
      const outcome = await pair(selected, name);
      if (outcome.ok) onIssued({ token: outcome.token, deviceName: outcome.deviceName });
      else setMessage(outcome.message);
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  }

  return <DialogoDispositivo titleId="pair-device-title" title="Emparejar dispositivo" busy={submitting} closeLabel="Cerrar emparejamiento" onClose={onClose}>
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="text-xs font-bold text-muted flex flex-col gap-2">Sección
        <select value={sectionId} required disabled={submitting} onChange={event => setSectionId(event.target.value)} className={input}>
          <option value="">Elige una sección</option>
          {sections.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {activeInSection > 0 && <p role="status" className="text-[11px] text-warning-ink bg-white border border-warning-ink/30 rounded-xl px-3 py-2">
        Esta sección ya tiene {activeInSection} {activeInSection === 1 ? 'dispositivo activo' : 'dispositivos activos'}. Puedes emparejar otro, pero revisa que no sea un duplicado.
      </p>}
      <label className="text-xs font-bold text-muted flex flex-col gap-2">Nombre del dispositivo
        <input type="text" value={name} required maxLength={DEVICE_NAME_MAX} disabled={submitting} aria-describedby="pair-device-counter"
          onChange={event => setName(event.target.value)} className={`${input} font-normal`} />
        <span id="pair-device-counter" className="text-[11px] font-medium text-muted self-end">{name.length}/{DEVICE_NAME_MAX}</span>
      </label>
      {message && <p role="alert" className="text-xs text-ink border border-line rounded-xl bg-white px-3 py-2">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} disabled={submitting} className={button}>Cancelar</button>
        <button type="submit" disabled={submitting} className={primaryButton}>{submitting ? 'Emparejando...' : 'Emparejar'}</button>
      </div>
    </form>
  </DialogoDispositivo>;
}

/** SECURITY: muestra el código del dispositivo una sola vez. Al desmontarse, el estado que lo contiene se descarta. */
function TokenDialog({ token, deviceName, onClose }: { token: string; deviceName: string; onClose: () => void }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) throw new Error('clipboard');
      await navigator.clipboard.writeText(token);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return <DialogoDispositivo titleId="device-token-title" title="Código del dispositivo" closeLabel="Cerrar código del dispositivo" dismissible={false} onClose={onClose}>
    <p className="text-xs text-muted mb-3">Dispositivo «{deviceName}» emparejado. Ingresa este código en el lector para activarlo.</p>
    <p role="alert" className="text-[11px] text-ink bg-accent-soft border border-line rounded-xl px-3 py-2 mb-3">
      No se volverá a mostrar. Cópialo ahora y pégalo en el lector; no lo compartas por chat ni correo. Si lo pierdes, revoca el dispositivo y empareja otro.
    </p>
    <code className="block break-all select-all rounded-xl border border-line bg-neutral/40 px-3 py-3 text-xs font-mono text-ink">{token}</code>
    <div role="status" className="min-h-5 mt-2 text-xs">{copyState === 'copied' ? <span className="text-success-ink font-semibold">Código copiado.</span> : copyState === 'failed' ? <span className="text-ink">{COPY_FAILED}</span> : null}</div>
    <div className="flex flex-wrap justify-end gap-2 mt-3">
      <button type="button" onClick={copy} className={button}>Copiar</button>
      <button type="button" onClick={onClose} className={primaryButton}>Listo</button>
    </div>
  </DialogoDispositivo>;
}

function RevokeDialog({ device, revoke, onClose, onRevoked }: {
  device: AttendanceDeviceRow; revoke: (id: number) => Promise<{ ok: true } | { ok: false; message: string }>; onClose: () => void; onRevoked: () => void;
}) {
  const sending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setSubmitting(true);
    setMessage(null);
    try {
      const outcome = await revoke(device.id);
      if (outcome.ok) { onRevoked(); onClose(); }
      else setMessage(outcome.message);
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  }

  return <DialogoDispositivo titleId="revoke-device-title" title="Revocar dispositivo" busy={submitting} closeLabel="Cerrar revocación" onClose={onClose}>
    <p className="text-xs text-ink">¿Revocar el dispositivo «{device.name}» de {device.sectionLabel}? Dejará de registrar lecturas y no se puede reactivar: tendrás que emparejar uno nuevo.</p>
    {message && <p role="alert" className="mt-3 text-xs text-ink border border-line rounded-xl bg-white px-3 py-2">{message}</p>}
    <div className="flex flex-wrap justify-end gap-2 mt-4">
      <button type="button" onClick={onClose} disabled={submitting} className={button}>Cancelar</button>
      <button type="button" onClick={confirm} disabled={submitting} className={primaryButton}>{submitting ? 'Revocando...' : 'Revocar'}</button>
    </div>
  </DialogoDispositivo>;
}
