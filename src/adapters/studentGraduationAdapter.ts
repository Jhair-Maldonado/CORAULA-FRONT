/**
 * Egreso de 5.º de secundaria (FRONT #202): del contrato de PR BACK #185 (issue #145) al modelo de la vista.
 * Funciones puras. Ningún campo visible expone ids, enums crudos ni fechas ISO (R8) y todo tolera nulos (R11).
 */
import type {
  GraduationConfirmResponse, GraduationExclusionReason, GraduationPreviewResponse, GraduationPreviewRow,
} from '@/types/studentGraduationApi';

export const GRADUATION_NO_NAME = 'Nombre no disponible';
export const GRADUATION_UNKNOWN_REASON = 'Motivo no disponible';
export const GRADUATION_NO_DATE = 'Sin fecha';

const REASON_LABELS: Record<GraduationExclusionReason, string> = {
  NOT_FIFTH_SECONDARY: 'No cursa 5.º de secundaria',
  ENROLLMENT_NOT_COMPLETED: 'La matrícula no está finalizada',
  ALREADY_GRADUATED: 'Ya egresó',
  STUDENT_NOT_ELIGIBLE: 'Su estado no permite el egreso (retirado o de baja)',
  ACTIVE_ENROLLMENT_EXISTS: 'Tiene una matrícula activa',
};

/** Texto de un motivo de exclusión; un motivo ausente o que el backend añada después se muestra como «Motivo no disponible». */
export function graduationReasonLabel(reason: string | null | undefined): string {
  return reason && Object.hasOwn(REASON_LABELS, reason) ? REASON_LABELS[reason as GraduationExclusionReason] : GRADUATION_UNKNOWN_REASON;
}

/** `YYYY-MM-DD` → `dd/mm/aaaa` (es-PE). La fecha es un día de calendario de Lima: se formatea sin convertir de zona. */
export function formatGraduationDate(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return GRADUATION_NO_DATE;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? GRADUATION_NO_DATE : date.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

export interface GraduationRowView {
  /** Para identificar la acción; nunca se muestra. */
  enrollmentId: number;
  studentId: number;
  name: string;
  /** «5.º B». */
  sectionLabel: string;
  reason: GraduationExclusionReason | null;
  reasonLabel: string | null;
}

export interface GraduationPreviewView {
  canConfirm: boolean;
  candidates: GraduationRowView[];
  /** Excluidos de 5.º de secundaria, con su motivo. */
  excluded: GraduationRowView[];
  /** Los que tienen la matrícula sin finalizar: se pueden finalizar desde la pantalla. */
  pendingCompletion: GraduationRowView[];
  /** Matrículas de otros grados: solo se cuentan, no se nombran. */
  otherGradesCount: number;
  otherGradesLabel: string | null;
  /** Alumnos distintos entre los candidatos. */
  studentCount: number;
  enrollmentCount: number;
  /** «3 alumnos» o «3 alumnos (4 matrículas)». */
  countLabel: string;
  /** Exactamente las matrículas de los candidatos mostrados. */
  enrollmentIds: number[];
  /** No hay candidatos ni excluidos de 5.º de secundaria. */
  isEmpty: boolean;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function sectionLabel(row: GraduationPreviewRow): string {
  const section = row.section?.trim();
  return section ? `${row.grade}.º ${section}` : `${row.grade}.º`;
}

function rowView(row: GraduationPreviewRow): GraduationRowView {
  const reason = row.exclusionReason && Object.hasOwn(REASON_LABELS, row.exclusionReason) ? row.exclusionReason as GraduationExclusionReason : null;
  return {
    enrollmentId: row.enrollmentId, studentId: row.studentId, name: row.fullName?.trim() || GRADUATION_NO_NAME, sectionLabel: sectionLabel(row),
    reason, reasonLabel: row.exclusionReason === null ? null : graduationReasonLabel(row.exclusionReason),
  };
}

/** DECISION(#202): el lote es completo y la cifra que se pide escribir cuenta alumnos distintos, no matrículas. */
export function adaptGraduationPreview(preview: GraduationPreviewResponse): GraduationPreviewView {
  const candidates = preview.candidates.map(rowView);
  // DECISION(#202): privacidad. Solo se nombra a quien el motivo (conocido) identifica como de 5.º de secundaria. El backend lista todo
  // el colegio con NOT_FIFTH_SECONDARY, y un motivo desconocido no permite saber el grado: ambos solo se cuentan, sin nombre.
  const namedReasons = Object.keys(REASON_LABELS).filter(reason => reason !== 'NOT_FIFTH_SECONDARY');
  const isNamed = (row: GraduationPreviewRow) => row.exclusionReason !== null && namedReasons.includes(row.exclusionReason);
  const otherGradesCount = preview.excluded.filter(row => !isNamed(row)).length;
  const hasUnrecognized = preview.excluded.some(row => !isNamed(row) && row.exclusionReason !== 'NOT_FIFTH_SECONDARY');
  const excluded = preview.excluded.filter(isNamed).map(rowView);
  const studentCount = new Set(candidates.map(row => row.studentId)).size;
  const enrollmentCount = candidates.length;
  return {
    canConfirm: preview.canConfirm,
    candidates,
    excluded,
    pendingCompletion: excluded.filter(row => row.reason === 'ENROLLMENT_NOT_COMPLETED'),
    otherGradesCount,
    otherGradesLabel: otherGradesCount > 0
      ? `${otherGradesCount} ${otherGradesCount === 1 ? 'matrícula' : 'matrículas'} de otros grados${hasUnrecognized ? ' o sin motivo reconocido' : ''} no ${otherGradesCount === 1 ? 'participa' : 'participan'} en el egreso.` : null,
    studentCount,
    enrollmentCount,
    countLabel: enrollmentCount === studentCount ? plural(studentCount, 'alumno', 'alumnos')
      : `${plural(studentCount, 'alumno', 'alumnos')} (${plural(enrollmentCount, 'matrícula', 'matrículas')})`,
    enrollmentIds: candidates.map(row => row.enrollmentId),
    isEmpty: candidates.length === 0 && excluded.length === 0,
  };
}

/** Aviso cuando todavía no se puede confirmar. Sin la fecha del periodo (no se pudo leer) el texto no la menciona. */
export function graduationNotEndedMessage(periodEndDate: string | null | undefined): string {
  return periodEndDate && formatGraduationDate(periodEndDate) !== GRADUATION_NO_DATE
    ? `El periodo termina el ${formatGraduationDate(periodEndDate)}; el egreso se confirma desde el día siguiente.`
    : 'El egreso se confirma desde el día siguiente a la fecha final del periodo.';
}

export interface GraduationOutcomeRowView {
  /** Clave de lista; nunca se muestra. */
  key: number;
  name: string;
  text: string;
  tone: 'success' | 'neutral' | 'warning';
}

export interface GraduationResultView {
  rows: GraduationOutcomeRowView[];
  summary: string;
}

/**
 * Une el resultado (que no trae nombres) con la vista previa por matrícula. Los excluidos de 5.º de secundaria figuran como omitidos;
 * una matrícula que la vista previa no conoce se muestra sin nombre en lugar de ocultarse.
 */
export function adaptGraduationResult(result: GraduationConfirmResponse, preview: GraduationPreviewView): GraduationResultView {
  const names = new Map(preview.candidates.map(row => [row.enrollmentId, row.name]));
  const nameOf = (id: number) => names.get(id) ?? GRADUATION_NO_NAME;
  const rows: GraduationOutcomeRowView[] = [
    ...result.graduated.map(row => ({
      key: row.enrollmentId, name: nameOf(row.enrollmentId), tone: 'success' as const,
      text: `Egresado el ${formatGraduationDate(row.graduationDate)}; el apoderado puede consultar hasta ${formatGraduationDate(row.accessUntil)}`,
    })),
    ...result.alreadyGraduated.map(row => ({ key: row.enrollmentId, name: nameOf(row.enrollmentId), tone: 'neutral' as const, text: 'Ya había egresado' })),
    ...preview.excluded.map(row => ({ key: row.enrollmentId, name: row.name, tone: 'warning' as const, text: `Omitido: ${row.reasonLabel ?? GRADUATION_UNKNOWN_REASON}` })),
  ];
  return {
    rows,
    summary: `Matrículas egresadas ahora: ${result.graduated.length}. Ya egresadas antes: ${result.alreadyGraduated.length}.`,
  };
}
