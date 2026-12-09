// Utilidades compartidas por las descargas de PDF con JWT (libretas del apoderado y del alumno, expediente de retiro de FRONT #203).
import { isAxiosError } from 'axios';

/**
 * Con `responseType: 'blob'` el cuerpo de un error llega como Blob: se convierte a objeto para que `contractErrorCode`
 * pueda leer su `code`. Un cuerpo ilegible o no objeto queda en `null`. Devuelve el mismo error recibido.
 */
export async function withJsonErrorBody(error: unknown): Promise<unknown> {
  if (!isAxiosError(error) || !error.response || !(error.response.data instanceof Blob)) return error;
  let data: unknown = null;
  try { data = JSON.parse(await error.response.data.text()); } catch { data = null; }
  error.response.data = data && typeof data === 'object' ? data : null;
  return error;
}

/**
 * Nombre de archivo a partir de Content-Disposition, saneado: solo [A-Za-z0-9_.-], sin rutas y con extensión .pdf.
 * Si falta o no es válido, usa el nombre de respaldo.
 */
export function pdfFileNameFromDisposition(contentDisposition: unknown, fallback: string): string {
  const header = typeof contentDisposition === 'string' ? contentDisposition : '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  let name = '';
  if (match) {
    try { name = decodeURIComponent(match[1]); } catch { name = match[1]; }
  }
  name = name.split(/[\\/]/).pop()?.replace(/[^A-Za-z0-9_.-]/g, '').replace(/^\.+/, '') ?? '';
  if (!/\.pdf$/i.test(name) || name.length > 120 || name.length <= 4) return fallback;
  return name;
}
