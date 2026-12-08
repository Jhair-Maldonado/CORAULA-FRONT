// Presentación compartida de un archivo de material (docente, gestión y alumno): tamaño legible y formato por tipo MIME.
// Solo los tipos que acepta el backend (MATERIAL_FILE_TYPES de classMaterialsContract.ts).

/** Tamaño legible: «512 B», «240.0 KB», «1.0 MB». */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MATERIAL_FORMAT_LABELS: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
};

/** Etiqueta del formato; un tipo desconocido se devuelve tal cual (el contrato ya lo rechaza al parsear). */
export function materialFormatLabel(mimeType: string): string {
  return MATERIAL_FORMAT_LABELS[mimeType] ?? mimeType;
}
