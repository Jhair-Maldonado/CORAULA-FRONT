/**
 * Catálogo central de permisos de la interfaz (FRONT #167).
 *
 * SOLO controla qué ve y qué puede intentar el usuario en la UI: la autorización real es del backend
 * (SecurityConfiguration + @PreAuthorize). Los roles de cada acción copian `docs/permisos/matriz.yaml` del backend;
 * `tests/permissions.test.tsx` los compara con la copia `tests/fixtures/permisos-matriz.yaml`.
 * Módulo puro: sin React ni acceso a red. Los componentes lo consumen con `useCan` (`src/hooks/useCan.ts`).
 * Ver `docs/permisos.md` para añadir una acción.
 */
import type { BackendRole } from '@/types';

const A = 'ADMINISTRADOR';
const D = 'DIRECTIVO';
const DO = 'DOCENTE';
const AP = 'APODERADO';
const ES = 'ESTUDIANTE';

/**
 * Acciones de la UI y los roles que pueden ejecutarlas.
 * Convención: `<entidad>.<verbo>`; separar lectura (`read`) de escritura cuando la matriz las distingue.
 */
export const ACTION_ROLES = {
  /** Entrar al portal de administración (cualquier ruta bajo /api/v1/management). */
  'portal.admin': [A, D],
  'period.read': [A, D],
  'period.manage': [A],
  'justification.read': [A, D],
  /** Solo la Secretaría (DIRECTIVO) resuelve justificaciones. */
  'justification.decide': [D],
  'staff.manage': [A],
  // La matriz del backend ya restringe la auditoría a ADMINISTRADOR (P2 de BACK #135).
  'audit.read': [A],
  /** Alertas de seguridad (FRONT #186): consultarlas y registrar su revisión, solo ADMINISTRADOR. */
  'securityAlert.read': [A],
  'securityAlert.review': [A],
  /** Bandeja de incidencias de la Dirección (FRONT #209): lista y detalle, solo ADMINISTRADOR. */
  'incident.read': [A],
  'student.create': [A],
  'enrollment.withdraw': [A],
  'enrollment.create': [A],
  /** Finalizar una matrícula ACTIVA (FRONT #202): requisito del egreso. */
  'enrollment.complete': [A],
  /** Egreso de 5.º de secundaria por lote (FRONT #202; PR BACK #185, issue #145): vista previa y confirmación. */
  'student.graduate': [A],
  /** Suspender, reactivar y desactivar un alumno. */
  'student.changeState': [A],
  'guardian.create': [A],
  'teacher.account.create': [A],
  /** Desactivar y reactivar una cuenta de usuario. */
  'account.changeState': [A],
  /** Desbloquear una cuenta (cierra sus sesiones) y restablecer su contraseña por correo. */
  'account.unlock': [A],
  'account.passwordReset': [A],
  /** Reenviar credenciales al apoderado principal de un alumno. */
  'student.credentials.resend': [A],
  'section.manage': [A],
  'attendance.contingency.save': [A],
  'bimester.annul': [A],
  /** Revisar, publicar y reabrir la publicación de un bimestre. */
  'bimester.publish': [A],
  'bimester.gradeWindow.manage': [A],
  'earlyAlert.evaluate': [A],
  'grade.read': [A, D],
  'grade.correct': [A],
  'activityGrade.history.read': [A],
  'student.import.preview': [A, D],
  'student.import.confirm': [A],
  /** Bandeja de notificaciones propia (FRONT #185): la campana y la vista de notificaciones, para los cinco roles. */
  'notifications.inbox': [A, D, DO, AP, ES],
  /** Mensajería supervisada (FRONT #187): ver conversaciones y mensajes, escribir y reportar, en los portales docente, apoderado y alumno. */
  'conversation.read': [DO, AP, ES],
  'conversation.send': [DO, AP, ES],
  'message.report': [DO, AP, ES],
  /** Iniciar una conversación: docente y apoderado; el alumno solo responde. */
  'conversation.start': [DO, AP],
  /** Docentes contactables de un hijo (solo el apoderado elige docente al iniciar). */
  'conversation.teachers': [AP],
  /** Moderación de la mensajería por la Dirección (FRONT #188): bandejas de reportes y alertas, y resolverlos con un motivo. */
  'messagingModeration.read': [A],
  'messagingModeration.resolve': [A],
  /** Lista de términos filtrados: ver, agregar y eliminar. */
  'messagingTerm.manage': [A],
  /** Lectura supervisada de una conversación, con motivo y auditoría por página. */
  'conversation.supervise': [A],
  /** Aceptar la política de uso (FRONT #200, RFC-027): solo el personal institucional; apoderado y alumno nunca la ven. */
  'usagePolicy.accept': [A, D, DO],
  /** Dispositivos de asistencia (FRONT #184): listar, emparejar y revocar, solo ADMINISTRADOR. */
  'attendanceDevice.manage': [A],
  /** Métricas de lecturas del lector en la sesión de asistencia (FRONT #184), solo DOCENTE dueño del curso. */
  'attendanceMetrics.read': [DO],
} as const satisfies Record<string, readonly BackendRole[]>;

/** Nombre de una acción del catálogo. */
export type Action = keyof typeof ACTION_ROLES;

/** Endpoint del backend que respalda una acción (ruta completa, como figura en la matriz). */
export interface ActionEndpoint {
  metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  ruta: string;
}

const M = '/api/v1/management';
const ep = (metodo: ActionEndpoint['metodo'], ruta: string): ActionEndpoint => ({ metodo, ruta: `${M}${ruta}` });

/**
 * Puente con la matriz del backend: endpoints que respalda cada acción. Los roles de la acción deben ser la intersección
 * de los de sus endpoints (o, con `prefijo`, la unión de los de todas las rutas bajo ese prefijo). Lo verifica la prueba.
 */
export const ACTION_ENDPOINTS: Record<Action, readonly ActionEndpoint[] | { prefijo: string }> = {
  'portal.admin': { prefijo: `${M}/` },
  'period.read': [ep('GET', '/academic-periods')],
  'period.manage': [
    ep('POST', '/academic-periods'),
    ep('PATCH', '/academic-periods/{id}'),
    ep('POST', '/academic-periods/{id}/deactivate'),
    ep('POST', '/academic-periods/{id}/reactivate'),
  ],
  'justification.read': [ep('GET', '/attendance-justifications'), ep('GET', '/attendance-justifications/{id}')],
  'justification.decide': [ep('POST', '/attendance-justifications/{id}/decision')],
  'staff.manage': [ep('GET', '/staff'), ep('POST', '/staff'), ep('GET', '/staff/{userId}')],
  'audit.read': [ep('GET', '/audit'), ep('GET', '/audit/{id}')],
  'securityAlert.read': [ep('GET', '/security-alerts')],
  'securityAlert.review': [ep('POST', '/security-alerts/{id}/review')],
  'incident.read': [ep('GET', '/incidents'), ep('GET', '/incidents/{id}')],
  'student.create': [ep('POST', '/students')],
  'enrollment.withdraw': [ep('PATCH', '/students/{studentId}/enrollments/{enrollmentId}/withdraw')],
  'enrollment.create': [ep('POST', '/students/{studentId}/enrollments')],
  'enrollment.complete': [ep('PATCH', '/students/{studentId}/enrollments/{enrollmentId}/complete')],
  'student.graduate': [
    ep('POST', '/academic-periods/{id}/graduation/preview'),
    ep('POST', '/academic-periods/{id}/graduation/confirm'),
  ],
  'student.changeState': [
    ep('PATCH', '/students/{studentId}/suspend'),
    ep('PATCH', '/students/{studentId}/reactivate'),
    ep('PATCH', '/students/{studentId}/deactivate'),
  ],
  'guardian.create': [ep('POST', '/students/{studentId}/guardians')],
  'teacher.account.create': [ep('POST', '/teachers/{teacherId}/account')],
  'account.changeState': [ep('PATCH', '/accounts/{userId}/deactivate'), ep('PATCH', '/accounts/{userId}/reactivate')],
  'account.unlock': [ep('POST', '/accounts/{userId}/unlock')],
  'account.passwordReset': [ep('POST', '/accounts/{userId}/password-reset')],
  'student.credentials.resend': [ep('POST', '/students/{id}/credentials/resend')],
  'section.manage': [ep('POST', '/sections'), ep('PATCH', '/sections/{id}')],
  'attendance.contingency.save': [ep('PUT', '/section-courses/{sectionCourseId}/attendance/{scheduleId}')],
  'bimester.annul': [ep('POST', '/bimesters/{id}/annul')],
  'bimester.publish': [
    ep('POST', '/bimesters/{b}/review'),
    ep('POST', '/bimesters/{b}/publish'),
    ep('POST', '/bimesters/{b}/reopen'),
  ],
  'bimester.gradeWindow.manage': [
    ep('POST', '/bimesters/{id}/grade-window/extension'),
    ep('PUT', '/bimesters/{id}/grade-window/registration-date'),
  ],
  'earlyAlert.evaluate': [ep('POST', '/bimesters/{bimesterId}/early-alerts/evaluate')],
  'grade.read': [ep('GET', '/section-courses/{sectionCourseId}/bimesters/{bimesterId}/criterion-grades')],
  'grade.correct': [ep('PATCH', '/criterion-grades/{gradeId}'), ep('PATCH', '/activity-grades/{gradeId}')],
  'activityGrade.history.read': [ep('GET', '/activity-grades/{gradeId}/history')],
  'student.import.preview': [ep('POST', '/students/import/preview')],
  'student.import.confirm': [ep('POST', '/students/import/confirm')],
  'notifications.inbox': [
    { metodo: 'GET', ruta: '/api/v1/me/notifications' },
    { metodo: 'PATCH', ruta: '/api/v1/me/notifications/{id}/read' },
  ],
  'conversation.read': [
    { metodo: 'GET', ruta: '/api/v1/me/conversations' },
    { metodo: 'GET', ruta: '/api/v1/me/conversations/{id}' },
    { metodo: 'GET', ruta: '/api/v1/me/conversations/{id}/messages' },
  ],
  'conversation.send': [{ metodo: 'POST', ruta: '/api/v1/me/conversations/{id}/messages' }],
  'message.report': [{ metodo: 'POST', ruta: '/api/v1/me/conversations/{id}/messages/{messageId}/reports' }],
  'conversation.start': [{ metodo: 'POST', ruta: '/api/v1/me/conversations' }],
  'conversation.teachers': [{ metodo: 'GET', ruta: '/api/v1/guardian/students/{studentId}/teachers' }],
  'messagingModeration.read': [
    { metodo: 'GET', ruta: '/api/v1/management/messaging/reports' },
    { metodo: 'GET', ruta: '/api/v1/management/messaging/alerts' },
  ],
  'messagingModeration.resolve': [
    { metodo: 'POST', ruta: '/api/v1/management/messaging/reports/{id}/resolve' },
    { metodo: 'POST', ruta: '/api/v1/management/messaging/alerts/{id}/resolve' },
  ],
  'messagingTerm.manage': [
    { metodo: 'GET', ruta: '/api/v1/management/messaging/terms' },
    { metodo: 'POST', ruta: '/api/v1/management/messaging/terms' },
    { metodo: 'DELETE', ruta: '/api/v1/management/messaging/terms/{id}' },
  ],
  'conversation.supervise': [{ metodo: 'POST', ruta: '/api/v1/management/messaging/conversations/{id}/supervise' }],
  'usagePolicy.accept': [
    { metodo: 'GET', ruta: '/api/v1/me/usage-policy' },
    { metodo: 'POST', ruta: '/api/v1/me/usage-policy/acceptance' },
  ],
  'attendanceDevice.manage': [
    ep('GET', '/attendance-devices'),
    ep('POST', '/attendance-devices'),
    ep('POST', '/attendance-devices/{id}/revoke'),
  ],
  'attendanceMetrics.read': [{ metodo: 'GET', ruta: '/api/v1/teacher/section-courses/{id}/attendance/metrics' }],
};

/** Datos de sesión que `canWithSession` necesita (subconjunto de AuthContext). */
export interface PermissionSession {
  status: 'loading' | 'authenticated' | 'unauthenticated';
  sessionValid: boolean;
  role: BackendRole | null;
}

/** Mensaje uniforme cuando el backend responde 403 a una escritura. */
export const FORBIDDEN_ACTION_MESSAGE = 'No tienes permiso para esta acción.';

const hasAction = (action: string): action is Action => Object.hasOwn(ACTION_ROLES, action);

/** Roles autorizados para la acción (vacío si no existe). Útil para `AuthGuard`. */
export function rolesFor(action: Action): readonly BackendRole[] {
  return hasAction(action) ? ACTION_ROLES[action] : [];
}

/** Indica si el rol puede ejecutar la acción. Falso con rol nulo o desconocido y con acción inexistente. */
export function can(role: string | null | undefined, action: Action): boolean {
  if (!role || !hasAction(action)) return false;
  return (ACTION_ROLES[action] as readonly string[]).includes(role);
}

/** Como `can`, pero exige además una sesión autenticada y vigente. */
export function canWithSession(auth: PermissionSession | null | undefined, action: Action): boolean {
  return !!auth && auth.status === 'authenticated' && auth.sessionValid && can(auth.role, action);
}

/** Error 403 de permisos (no el 403 del cambio obligatorio de contraseña ni el de la política de uso pendiente). */
export function isForbidden(error: unknown): boolean {
  const e = error as { response?: { status?: number; data?: { code?: string } } } | null | undefined;
  return e?.response?.status === 403 && e.response.data?.code !== 'PASSWORD_CHANGE_REQUIRED' && e.response.data?.code !== 'USAGE_POLICY_ACCEPTANCE_REQUIRED';
}
