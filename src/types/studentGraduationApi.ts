// PR BACK #185 (issue #145), docs/student-graduation.md del backend: egreso de 5.º de secundaria por lote.
// POST /management/academic-periods/{id}/graduation/preview | confirm, solo ADMINISTRADOR.

/** Motivos de exclusión conocidos. El backend puede añadir otros: la interfaz los trata como «Motivo no disponible». */
export type GraduationExclusionReason =
  | 'NOT_FIFTH_SECONDARY' | 'ENROLLMENT_NOT_COMPLETED' | 'ALREADY_GRADUATED' | 'STUDENT_NOT_ELIGIBLE' | 'ACTIVE_ENROLLMENT_EXISTS';

/** Fila de la vista previa: `exclusionReason` es null en los candidatos. No trae el nivel. */
export interface GraduationPreviewRow {
  enrollmentId: number;
  studentId: number;
  fullName: string | null;
  grade: number;
  section: string | null;
  exclusionReason: string | null;
}

export interface GraduationPreviewResponse {
  academicPeriodId: number;
  canConfirm: boolean;
  candidates: GraduationPreviewRow[];
  excluded: GraduationPreviewRow[];
}

export interface GraduationConfirmRequest {
  enrollmentIds: number[];
}

/** Fila del resultado: no trae el nombre; se une con la vista previa por `enrollmentId`. */
export interface GraduationResultRow {
  enrollmentId: number;
  studentId: number;
  /** `graduated` siempre trae las fechas; `alreadyGraduated` puede traerlas nulas. */
  graduationDate: string | null;
  accessUntil: string | null;
}

export interface GraduationConfirmResponse {
  graduated: GraduationResultRow[];
  alreadyGraduated: GraduationResultRow[];
}
