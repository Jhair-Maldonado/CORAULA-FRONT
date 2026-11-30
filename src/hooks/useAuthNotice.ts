'use client';

import { useEffect, useState } from 'react';
import { AUTH_NOTICE_TEXT, consumeAuthNotice } from '@/utils/authNotice';

/**
 * Texto del aviso de sesión pendiente (por ejemplo, sesión revocada), o null si no hay.
 * Lo consume una sola vez al montar. Con Strict Mode el efecto corre dos veces: la segunda lectura devuelve null
 * y no pisa el aviso ya guardado en el estado.
 */
export function useAuthNotice(): string | null {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    const kind = consumeAuthNotice();
    if (kind) setText(AUTH_NOTICE_TEXT[kind]);
  }, []);

  return text;
}
