'use client';

import { useRef, useState, type FormEvent } from 'react';
import { AlertCircleIcon, SmartPhone01Icon, ViewIcon, ViewOffIcon } from 'hugeicons-react';
import { useDeviceActivation } from '@/hooks/useDeviceActivation';
import { button, card, hint, input, label, primaryButton } from './estilosDispositivo';

/** Enmascara el texto con puntos sin usar `type="password"`: así el navegador no ofrece guardar el código en el gestor de contraseñas (M1). */
const MASKED = '[-webkit-text-security:disc]';
const PASTE_FAILED = 'No se pudo leer el portapapeles. Pega el código manualmente en el campo.';

/**
 * Pantalla de activación del lector (FRONT #183, D3). El código que entrega la Dirección se pega o se escribe; solo se guarda
 * si el backend lo acepta con un latido de prueba.
 * SECURITY: el campo es de texto enmascarado por CSS (no `type="password"`, para que Chrome y Android no ofrezcan guardarlo en el
 * gestor de contraseñas), con opción «Mostrar», sin autocompletado ni corrección. Sin `name` y sin campo de usuario: el formulario no
 * parece un inicio de sesión. El código no se escribe en la URL, la consola ni los mensajes.
 */
export default function VistaActivarDispositivo({ onActivated }: { onActivated: () => void }) {
  const activation = useDeviceActivation();
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const paste = async () => {
    setPasteError(null);
    try {
      setValue((await navigator.clipboard.readText()).trim());
      activation.clearError();
    } catch {
      setPasteError(PASTE_FAILED);
      field.current?.focus();
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const outcome = await activation.activate(value);
    if (outcome.ok) { setValue(''); onActivated(); }
  };

  const error = pasteError ?? activation.error;

  return <form onSubmit={submit} className={card} noValidate autoComplete="off">
    <header className="flex items-center gap-3">
      <span className="w-12 h-12 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0"><SmartPhone01Icon size={26} aria-hidden="true" /></span>
      <div className="min-w-0">
        <h1 className="text-xl font-bold text-ink">Activar lector de asistencia</h1>
        <p className={hint}>Usa el código que te entregó la Dirección al emparejar este dispositivo.</p>
      </div>
    </header>

    <div className="flex flex-col gap-2">
      <label htmlFor="device-code" className={label}>Código del dispositivo</label>
      <div className="flex gap-2">
        <input
          ref={field} id="device-code" type="text" value={value} onChange={event => { setValue(event.target.value); setPasteError(null); activation.clearError(); }}
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={100} disabled={activation.pending}
          data-lpignore="true" data-1p-ignore="true" data-form-type="other" inputMode="text"
          aria-invalid={error ? true : undefined} aria-describedby={error ? 'device-code-error' : undefined} className={`${input} ${visible ? '' : MASKED}`}
        />
        <button type="button" onClick={() => setVisible(current => !current)} aria-pressed={visible} aria-label={visible ? 'Ocultar código' : 'Mostrar código'} className={`${button} px-3`}>
          {visible ? <ViewOffIcon size={22} aria-hidden="true" /> : <ViewIcon size={22} aria-hidden="true" />}
        </button>
      </div>
      <button type="button" onClick={paste} disabled={activation.pending} className={button}>Pegar</button>
    </div>

    {error && <p id="device-code-error" role="alert" className="flex items-start gap-2 p-3 rounded-xl border border-line bg-accent-soft text-ink text-sm">
      <AlertCircleIcon size={20} aria-hidden="true" className="text-accent shrink-0 mt-0.5" />{error}
    </p>}

    <button type="submit" disabled={activation.pending || value.trim().length === 0} className={primaryButton}>{activation.pending ? 'Activando...' : 'Activar'}</button>
    <p className={hint}>Este lector es una simulación: no se lee ninguna huella.</p>
  </form>;
}
