import { Alert02Icon, CheckmarkCircle02Icon, Clock01Icon, FingerPrintIcon, InformationCircleIcon, WifiDisconnected01Icon } from 'hugeicons-react';
import type { CaptureTone } from '@/adapters/deviceAttendanceAdapter';

/** Estado visible del sensor: cada uno lleva icono y texto, nunca solo color. */
export type SensorState = 'activating' | 'ready' | 'reading' | 'offline' | 'unavailable' | CaptureTone;

const STYLES: Record<SensorState, { ring: string; icon: React.ReactNode }> = {
  activating: { ring: 'border-line bg-neutral/40 text-muted', icon: <Clock01Icon size={56} aria-hidden="true" /> },
  ready: { ring: 'border-line bg-neutral/40 text-ink', icon: <FingerPrintIcon size={64} aria-hidden="true" /> },
  reading: { ring: 'border-accent bg-accent-soft text-accent animate-pulse motion-reduce:animate-none', icon: <FingerPrintIcon size={64} aria-hidden="true" /> },
  offline: { ring: 'border-warning-ink/40 bg-white text-warning-ink', icon: <WifiDisconnected01Icon size={56} aria-hidden="true" /> },
  unavailable: { ring: 'border-line bg-neutral/40 text-muted', icon: <InformationCircleIcon size={56} aria-hidden="true" /> },
  success: { ring: 'border-success-ink/40 bg-success text-success-ink', icon: <CheckmarkCircle02Icon size={64} aria-hidden="true" /> },
  late: { ring: 'border-warning-ink/40 bg-white text-warning-ink', icon: <CheckmarkCircle02Icon size={64} aria-hidden="true" /> },
  info: { ring: 'border-line bg-neutral/40 text-ink', icon: <InformationCircleIcon size={56} aria-hidden="true" /> },
  failure: { ring: 'border-accent/40 bg-accent-soft text-accent', icon: <Alert02Icon size={56} aria-hidden="true" /> },
};

/**
 * Sensor dibujado del lector simulado (FRONT #183): un círculo con el estado actual y su texto en una región `aria-live`.
 * Es solo un dibujo: no lee ninguna huella (R9: excepción aprobada por RFC-025).
 */
export function SensorHuella({ state, text }: { state: SensorState; text: string }) {
  const { ring, icon } = STYLES[state];
  return <div className="flex flex-col items-center gap-4 py-2">
    <div data-sensor-state={state} className={`w-36 h-36 rounded-full border-4 flex items-center justify-center ${ring}`}>{icon}</div>
    <p role="status" aria-live="polite" className="text-2xl font-bold text-ink text-center break-words min-h-16">{text}</p>
  </div>;
}
