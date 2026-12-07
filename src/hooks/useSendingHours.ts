'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { isWithinSendingHours } from '@/lib/messagingSchedule';
import { isMockDataEnabled } from '@/lib/mockMode';
import { limaToday } from '@/lib/limaClock';

/** Reloj de la mensajería: las pruebas lo sustituyen con un `Provider`. */
export const MessagingClockContext = createContext<(() => Date) | null>(null);

/**
 * Reloj por defecto. En modo MOCK devuelve las 10:00 de Lima de hoy, igual que el backend simulado
 * (`src/mocks/http/fixtures/messaging.ts`), para poder probar el envío a cualquier hora; fuera de MOCK es la hora real.
 */
export function defaultMessagingClock(): Date {
  return isMockDataEnabled() ? new Date(`${limaToday()}T10:00:00-05:00`) : new Date();
}

export const SENDING_HOURS_REFRESH_MS = 30_000;

/**
 * Indica si ahora cae en la ventana de envío (8:00 a 18:00, Lima) y se reevalúa cada 30 s. Es solo indicativo: el 409
 * `MESSAGING_OUTSIDE_HOURS` del backend manda. El intervalo se limpia al desmontar.
 */
export function useSendingHours(): boolean {
  const clock = useContext(MessagingClockContext) ?? defaultMessagingClock;
  const [within, setWithin] = useState(() => isWithinSendingHours(clock()));
  useEffect(() => {
    const timer = setInterval(() => setWithin(isWithinSendingHours(clock())), SENDING_HOURS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [clock]);
  return within;
}
