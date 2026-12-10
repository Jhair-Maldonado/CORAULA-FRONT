'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { WifiDisconnected01Icon } from 'hugeicons-react';
import type { AppMode } from '@/config/appConfig';
import { DEVICE_STUDENT_CODE_MAX, DEVICE_DEFAULT_REJECTION_RATE, effectiveRejectionRate, isRejectionRateAdjustable, resolveDeviceScheduleId } from '@/config/deviceConfig';
import { useDeviceCapture } from '@/hooks/useDeviceCapture';
import { useDeviceHeartbeat } from '@/hooks/useDeviceHeartbeat';
import { useDeviceWakeLock } from '@/hooks/useDeviceWakeLock';
import { SensorHuella, type SensorState } from './sensorHuella';
import { button, card, hint, input, label, primaryButton } from './estilosDispositivo';

const RATE_OPTIONS = [0, 0.01, 0.1, 0.5, 1] as const;
const percent = (rate: number) => `${Math.round(rate * 100)} %`;

export interface VistaLectorDispositivoProps {
  /** El backend rechazó la credencial: la pantalla padre pasa a «revocado». */
  onRevoked: () => void;
  /** «Olvidar este dispositivo» confirmado. */
  onForget: () => void;
  /** Tras activar con éxito en esta carga: recuerda borrar el código del portapapeles (no se lee el portapapeles). */
  showClipboardNotice?: boolean;
  /**
   * Sesión vigente contra la que registrar. Por defecto, la del modo de ejecución (solo MOCK).
   * @internal Solo para pruebas. Fuera de MOCK la captura sigue bloqueada (D10) aunque se pase un valor.
   */
  scheduleId?: number | null;
  /** @internal Solo para pruebas: modo de ejecución contra el que se comprueba la captura. */
  mode?: AppMode;
}

/**
 * Pantalla del lector (FRONT #183): nombre del dispositivo, campo «Código del alumno», sensor dibujado y estados (activando, listo,
 * leyendo, éxito, fallo, sin sesión, sin conexión). El nombre del alumno nunca se muestra (D6).
 * DECISION(#183): la identificación es solo por código escrito (D4, sin QR). La biometría es simulada: la pantalla lo avisa siempre.
 */
export default function VistaLectorDispositivo({ onRevoked, onForget, showClipboardNotice = false, scheduleId = resolveDeviceScheduleId(), mode }: VistaLectorDispositivoProps) {
  const heartbeat = useDeviceHeartbeat(true, onRevoked);
  useDeviceWakeLock(true);
  const adjustable = isRejectionRateAdjustable();
  const [requestedRate, setRequestedRate] = useState<number>(DEVICE_DEFAULT_REJECTION_RATE);
  const rejectionRate = effectiveRejectionRate(requestedRate);
  const reader = useDeviceCapture({ scheduleId, rejectionRate, onRevoked, mode });
  const [code, setCode] = useState('');
  const [confirmingForget, setConfirmingForget] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // Lector disponible: el campo del código queda enfocado para escribir sin tocar la pantalla.
  useEffect(() => { if (reader.available) field.current?.focus(); }, [reader.available]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reader.phase === 'reading') return;
    const value = code;
    setCode('');
    field.current?.focus();
    void reader.capture(value);
  };

  const offline = heartbeat.phase === 'offline';
  let state: SensorState;
  let text: string;
  if (reader.phase === 'reading') { state = 'reading'; text = 'Leyendo...'; }
  else if (reader.phase === 'result' && reader.view) { state = reader.view.tone; text = reader.view.title; }
  else if (!reader.available) { state = 'unavailable'; text = 'La captura aún no está disponible en este lector'; }
  else if (heartbeat.phase === 'starting') { state = 'activating'; text = 'Activando lector...'; }
  else if (offline) { state = 'offline'; text = 'Sin conexión'; }
  else { state = 'ready'; text = 'Listo para leer'; }

  return <div className={card}>
    <header>
      <p className={hint}>Lector de asistencia</p>
      <h1 className="text-xl font-bold text-ink break-words">{heartbeat.deviceName ?? 'Activando...'}</h1>
    </header>

    {showClipboardNotice && <p className="p-3 rounded-xl border border-line bg-neutral/40 text-ink text-sm">Borra el código del portapapeles si lo copiaste.</p>}

    {/* El sensor ya anuncia «Sin conexión» (aria-live): el banner solo se anuncia cuando el sensor muestra otro estado. */}
    {offline && <p role={state === 'offline' ? undefined : 'status'} className="flex items-center gap-2 p-3 rounded-xl border border-warning-ink/30 bg-white text-warning-ink text-sm font-semibold">
      <WifiDisconnected01Icon size={20} aria-hidden="true" className="shrink-0" />Sin conexión. Se reintentará automáticamente.
    </p>}

    <SensorHuella state={state} text={text} />

    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <label htmlFor="student-code" className={label}>Código del alumno</label>
      <input
        ref={field} id="student-code" type="text" value={code} onChange={event => setCode(event.target.value)} maxLength={DEVICE_STUDENT_CODE_MAX}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} disabled={!reader.available} className={input}
      />
      <button type="submit" disabled={!reader.available || reader.phase === 'reading'} className={primaryButton}>Registrar</button>
    </form>

    <p className={hint}>Simulación: no se lee ninguna huella.</p>

    {adjustable && <div className="flex flex-col gap-2 p-3 rounded-xl border border-dashed border-line">
      <label htmlFor="rejection-rate" className={label}>Tasa de rechazo simulada (solo pruebas)</label>
      <select id="rejection-rate" value={requestedRate} onChange={event => setRequestedRate(Number(event.target.value))} className={input}>
        {RATE_OPTIONS.map(rate => <option key={rate} value={rate}>{percent(rate)}</option>)}
      </select>
    </div>}

    {confirmingForget
      ? <div role="group" aria-label="Confirmar olvidar dispositivo" className="flex flex-col gap-3 p-3 rounded-xl border border-line bg-accent-soft">
        <p className="text-sm text-ink font-semibold">¿Olvidar este dispositivo? Tendrás que activarlo de nuevo con un código de la Dirección.</p>
        <div className="flex gap-2">
          <button type="button" onClick={onForget} className={`${primaryButton} flex-1`}>Sí, olvidar</button>
          <button type="button" onClick={() => setConfirmingForget(false)} className={`${button} flex-1`}>Cancelar</button>
        </div>
      </div>
      : <button type="button" onClick={() => setConfirmingForget(true)} className={button}>Olvidar este dispositivo</button>}
  </div>;
}
