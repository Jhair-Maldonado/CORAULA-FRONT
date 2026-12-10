'use client';

import { useState } from 'react';
import { useDeviceToken } from '@/hooks/useDeviceToken';
import VistaActivarDispositivo from './vistaActivarDispositivo';
import VistaDispositivoRevocado from './vistaDispositivoRevocado';
import VistaLectorDispositivo from './vistaLectorDispositivo';

/**
 * Pantalla pública del lector simulado (`/dispositivo`, FRONT #183). No usa la sesión de usuario: elige entre activar,
 * leer y «revocado» según la credencial del dispositivo.
 */
export default function VistaDispositivo() {
  const credential = useDeviceToken();
  // Aviso de B4: solo tras activar en esta carga de la pantalla; no se persiste.
  const [justActivated, setJustActivated] = useState(false);
  if (credential.status === 'loading') return <p role="status" className="text-sm text-muted">Cargando...</p>;
  if (credential.status === 'revoked') return <VistaDispositivoRevocado onRestart={credential.restart} />;
  if (credential.status === 'active') return <VistaLectorDispositivo onRevoked={credential.markRevoked} onForget={credential.forget} showClipboardNotice={justActivated} />;
  return <VistaActivarDispositivo onActivated={() => { setJustActivated(true); credential.markActive(); }} />;
}
