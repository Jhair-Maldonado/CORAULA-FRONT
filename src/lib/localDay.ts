/**
 * Convierte un día local `YYYY-MM-DD` (como entrega `<input type="date">`) en el Instant ISO de su medianoche local.
 * Con `nextDay` devuelve la medianoche del día siguiente: sirve de límite superior exclusivo («hasta» incluye el día completo).
 * Devuelve undefined si el valor está vacío o no es una fecha válida.
 */
export function localDayISO(value: string, nextDay = false): string | undefined {
  if (!value) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day + (nextDay ? 1 : 0));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
