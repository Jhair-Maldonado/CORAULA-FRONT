// Egreso de 5.º de secundaria por lote y finalización de matrícula (FRONT #202; PR BACK #185, issue #145), solo ADMINISTRADOR.
// Réplica de StudentGraduationController y de PATCH .../enrollments/{id}/complete: las escrituras se aplican en memoria sobre `store.graduation`.
import { asObject, fail, ok, positiveInt, type MockRoute } from '../mockHttp';
import { limaDayOf, type MockGraduationRow, type MockStore } from './shared';

const ADMIN_ONLY = ['ADMINISTRADOR'] as const;
const BASE = '/v1/management/academic-periods/:periodId/graduation';

type Reason = 'NOT_FIFTH_SECONDARY' | 'ENROLLMENT_NOT_COMPLETED' | 'ALREADY_GRADUATED' | 'STUDENT_NOT_ELIGIBLE' | 'ACTIVE_ENROLLMENT_EXISTS';

/** Motivo por el que la matrícula no entra al lote, o null si es candidata. */
function exclusionReason(row: MockGraduationRow): Reason | null {
  if (row.level !== 'SECONDARY' || row.grade !== 5) return 'NOT_FIFTH_SECONDARY';
  if (row.enrollmentStatus !== 'COMPLETED') return 'ENROLLMENT_NOT_COMPLETED';
  if (row.studentStatus === 'GRADUATED') return 'ALREADY_GRADUATED';
  if (row.studentStatus !== 'ACTIVE' && row.studentStatus !== 'SUSPENDED') return 'STUDENT_NOT_ELIGIBLE';
  if (row.hasOtherActiveEnrollment) return 'ACTIVE_ENROLLMENT_EXISTS';
  return null;
}

/** Un mes calendario inclusivo: el 31 de enero llega al último día de febrero. */
function accessUntilOf(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date, lastDay))).toISOString().slice(0, 10);
}

const periodOf = (store: MockStore, id: string) => {
  const periodId = positiveInt(id);
  return periodId === null ? null : store.periods.find(p => p.id === periodId) ?? null;
};

const canConfirm = (store: MockStore, endDate: string) => limaDayOf(store.now()) > endDate;
const PERIOD_NOT_FOUND = () => fail(404, 'El periodo académico no existe.', 'ACADEMIC_PERIOD_NOT_FOUND');

export const graduationRoutes: MockRoute[] = [
  {
    method: 'POST', pattern: `${BASE}/preview`, roles: ADMIN_ONLY,
    handler: ({ store, params }) => {
      const period = periodOf(store, params.periodId);
      if (!period) return PERIOD_NOT_FOUND();
      const rows = store.graduation.filter(r => r.academicPeriodId === period.id)
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es') || a.enrollmentId - b.enrollmentId)
        .map(r => ({ enrollmentId: r.enrollmentId, studentId: r.studentId, fullName: r.fullName, grade: r.grade, section: r.section, exclusionReason: exclusionReason(r) }));
      return ok({
        academicPeriodId: period.id, canConfirm: canConfirm(store, period.endDate),
        candidates: rows.filter(r => r.exclusionReason === null), excluded: rows.filter(r => r.exclusionReason !== null),
      });
    },
  },
  {
    method: 'POST', pattern: `${BASE}/confirm`, roles: ADMIN_ONLY,
    handler: ({ store, params, body }) => {
      const ids = asObject(body).enrollmentIds;
      if (!Array.isArray(ids) || !ids.length || !ids.every(id => Number.isSafeInteger(id) && id > 0) || new Set(ids).size !== ids.length) {
        return fail(400, 'Revisa las matrículas a egresar.', 'VALIDATION_ERROR');
      }
      const period = periodOf(store, params.periodId);
      if (!period) return PERIOD_NOT_FOUND();
      if (!canConfirm(store, period.endDate)) return fail(409, 'El periodo aún no termina.', 'GRADUATION_PERIOD_NOT_ENDED');
      const rows = (ids as number[]).map(id => store.graduation.find(r => r.academicPeriodId === period.id && r.enrollmentId === id));
      if (rows.some(r => !r)) return fail(404, 'Alguna matrícula no existe.', 'ENROLLMENT_NOT_FOUND');
      // Atómico: se revalida todo antes de modificar nada; un id que dejó de ser elegible revierte el lote completo.
      const found = rows as MockGraduationRow[];
      if (found.some(r => { const reason = exclusionReason(r); return reason !== null && reason !== 'ALREADY_GRADUATED'; })) {
        return fail(409, 'La lista de candidatos cambió.', 'GRADUATION_CANDIDATES_CHANGED');
      }
      const today = limaDayOf(store.now());
      const graduated: object[] = [], alreadyGraduated: object[] = [];
      for (const row of found) {
        // Un alumno con dos matrículas finalizadas egresa una vez; la otra figura como ya egresada.
        const already = row.studentStatus === 'GRADUATED';
        if (!already) {
          for (const sibling of store.graduation.filter(r => r.studentId === row.studentId)) { sibling.studentStatus = 'GRADUATED'; sibling.graduationDate = today; }
        }
        const date = row.graduationDate ?? today;
        (already ? alreadyGraduated : graduated).push({ enrollmentId: row.enrollmentId, studentId: row.studentId, graduationDate: date, accessUntil: accessUntilOf(date) });
      }
      return ok({ graduated, alreadyGraduated });
    },
  },
  {
    // Sin code en sus errores, como el backend: 404 (alumno o matrícula) y 409 (ajena al alumno o no ACTIVA).
    method: 'PATCH', pattern: '/v1/management/students/:studentId/enrollments/:enrollmentId/complete', roles: ADMIN_ONLY,
    handler: ({ store, params }) => {
      const studentId = positiveInt(params.studentId), enrollmentId = positiveInt(params.enrollmentId);
      const row = store.graduation.find(r => r.enrollmentId === enrollmentId);
      if (studentId === null || enrollmentId === null || !row || !store.graduation.some(r => r.studentId === studentId)) return fail(404, 'Matrícula no encontrada.');
      if (row.studentId !== studentId) return fail(409, 'La matrícula no pertenece al estudiante indicado.');
      if (row.enrollmentStatus !== 'ACTIVE') return fail(409, `Solo una matrícula ACTIVE puede completarse. Estado actual: ${row.enrollmentStatus}`);
      row.enrollmentStatus = 'COMPLETED';
      const period = store.periods.find(p => p.id === row.academicPeriodId)!;
      return ok({
        enrollmentId: row.enrollmentId, studentId: row.studentId, academicPeriodId: period.id, academicPeriodName: period.name,
        sectionId: 9000 + row.grade, level: row.level, grade: row.grade, sectionName: row.section, enrollmentDate: period.startDate,
        status: 'COMPLETED', withdrawalDate: null, withdrawalReason: null, withdrawalReasonCode: null,
      });
    },
  },
];
