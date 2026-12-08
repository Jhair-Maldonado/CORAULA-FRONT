/**
 * Horario de envío de la mensajería (FRONT #187): de 08:00 (incluido) a 18:00 (excluido), hora de America/Lima.
 * Solo es indicativo para la interfaz: el backend decide y responde 409 MESSAGING_OUTSIDE_HOURS fuera del horario.
 * La lectura de conversaciones no depende del horario. Módulo puro.
 */
import { limaMinutes } from '@/lib/limaClock';

/** 08:00 en minutos desde la medianoche. */
export const SENDING_START_MINUTE = 8 * 60;
/** 18:00 en minutos desde la medianoche (excluido). */
export const SENDING_END_MINUTE = 18 * 60;

/** Aviso permanente sobre el campo de envío. */
export const SENDING_NOTICE = 'Envío de mensajes de 8:00 a 18:00. No se permiten adjuntos.';
/** Aviso cuando el envío está deshabilitado por la hora. */
export const OUTSIDE_HOURS_NOTICE = 'Fuera del horario de envío (8:00 a 18:00). Puedes leer la conversación, pero no enviar mensajes.';

/** Indica si `now` cae en la ventana de envío [08:00, 18:00) de Lima. */
export function isWithinSendingHours(now: Date = new Date()): boolean {
  const minutes = limaMinutes(now);
  return minutes >= SENDING_START_MINUTE && minutes < SENDING_END_MINUTE;
}
