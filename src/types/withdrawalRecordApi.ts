// Expediente PDF de retiro o traslado (FRONT #203; PR BACK #185, issue #145; docs/student-withdrawal-record.md del backend).
// GET /api/v1/management/students/{studentId}/enrollments/{enrollmentId}/withdrawal-record.pdf devuelve un PDF, no JSON.

/** PDF del expediente ya validado y el nombre con que se guarda. Quien lo descargue libera el object URL después. */
export interface WithdrawalRecordPdf {
  blob: Blob;
  /** Nombre saneado de `Content-Disposition`, o `expediente-retiro-{enrollmentId}.pdf` si falta o no es válido. */
  fileName: string;
}
