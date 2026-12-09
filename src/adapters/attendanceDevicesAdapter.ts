import { toSectionLabels } from '@/adapters/teacherAssignmentAdapter';
import { formatLimaDateTime } from '@/services/padres/guardianIncidentsService';
import type { SectionLabel } from '@/types/adminTeacher';
import type { SectionResponse } from '@/types/sectionApi';
import type { AttendanceDeviceResponse } from '@/types/attendanceDevicesApi';

export const SECTION_UNAVAILABLE = 'Sección no disponible';
export const NO_HEARTBEAT = 'Sin latidos';
export const NO_DATA = '—';

/**
 * DECISION(#184): la conexión se toma del campo `online` del backend (ACTIVE y último latido en los últimos 90 s). El cliente no compara
 * `lastHeartbeat` con la hora local para no depender del reloj del navegador. El futuro endpoint del docente usará el mismo umbral
 * de 90 s, no el de 2 minutos de la especificación anterior.
 */

/** Fila de la tabla de dispositivos: sin enums, sin ISO y sin ids técnicos (R8). */
export interface AttendanceDeviceRow {
  /** Identificador interno, solo para la clave de la fila y la acción «Revocar». No se muestra. */
  id: number;
  sectionId: number;
  name: string;
  sectionLabel: string;
  stateLabel: 'Activo' | 'Revocado';
  isActive: boolean;
  /** «Conectado», «Sin señal» o «Pendiente de activar» (activo que nunca envió un latido); «—» si está revocado. */
  connectionLabel: 'Conectado' | 'Sin señal' | 'Pendiente de activar' | '—';
  online: boolean;
  lastHeartbeatLabel: string;
  pairedAtLabel: string;
  /** «—» mientras no esté revocado. */
  revokedAtLabel: string;
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return NO_DATA;
  return Number.isNaN(new Date(value).getTime()) ? NO_DATA : formatLimaDateTime(value);
}

/**
 * Periodo de referencia para rotular las secciones: el vigente (o, si no hay, el activo que empezó último) y los nombres de todos.
 * `currentId` nulo significa que no se pudo determinar: entonces toda sección lleva el nombre de su periodo.
 */
export interface PeriodContext {
  currentId: number | null;
  names: ReadonlyMap<number, string>;
}
export const NO_PERIOD_CONTEXT: PeriodContext = { currentId: null, names: new Map() };

/**
 * DECISION(#184): una sección «5° grado · Primaria · Sección A» se repite en cada periodo. El selector de emparejar ofrece solo las
 * secciones activas del periodo vigente y la tabla añade « · <periodo>» cuando la sección no es del vigente (o siempre, si no se
 * conoce el vigente), para que un dispositivo de un periodo anterior no parezca del actual.
 */
function sectionText(label: SectionLabel | undefined, section: SectionResponse | undefined, period: PeriodContext): string {
  if (!label) return SECTION_UNAVAILABLE;
  const base = `${label.nivelGrado} · ${label.seccion}`;
  const periodName = section ? period.names.get(section.academicPeriodId)?.trim() : undefined;
  return periodName && section && section.academicPeriodId !== period.currentId ? `${base} · ${periodName}` : base;
}

const LEVEL_ORDER: Readonly<Record<string, number>> = { PRIMARY: 0, SECONDARY: 1 };

/** Opciones del selector: secciones activas del periodo vigente, por nivel, grado y nombre. Sin periodo vigente, ninguna. */
export function toSectionOptions(sections: readonly SectionResponse[], period: PeriodContext = NO_PERIOD_CONTEXT): Array<{ value: number; label: string }> {
  if (period.currentId === null) return [];
  const labels = toSectionLabels(sections);
  return sections
    .filter(section => section.active && section.academicPeriodId === period.currentId)
    .sort((a, b) => (LEVEL_ORDER[a.level] ?? 9) - (LEVEL_ORDER[b.level] ?? 9) || a.grade - b.grade || a.name.localeCompare(b.name, 'es', { numeric: true }))
    .map(section => ({ value: section.id, label: sectionText(labels.get(section.id), section, period) }));
}

/** Convierte un dispositivo del backend en una fila. `pairedBy` se omite a propósito: solo es un id de usuario. */
export function toAttendanceDeviceRow(
  device: AttendanceDeviceResponse, sectionLabels: ReadonlyMap<number, SectionLabel>,
  sectionsById: ReadonlyMap<number, SectionResponse> = new Map(), period: PeriodContext = NO_PERIOD_CONTEXT,
): AttendanceDeviceRow {
  const active = device.state === 'ACTIVE';
  // Activo que nunca envió un latido: nadie ha ingresado todavía su código en el lector.
  const pending = active && !device.lastHeartbeat;
  return {
    id: device.id,
    sectionId: device.sectionId,
    name: device.name,
    sectionLabel: sectionText(sectionLabels.get(device.sectionId), sectionsById.get(device.sectionId), period),
    stateLabel: active ? 'Activo' : 'Revocado',
    isActive: active,
    connectionLabel: !active ? NO_DATA : pending ? 'Pendiente de activar' : device.online ? 'Conectado' : 'Sin señal',
    online: active && !pending && device.online === true,
    lastHeartbeatLabel: device.lastHeartbeat ? dateLabel(device.lastHeartbeat) : NO_HEARTBEAT,
    pairedAtLabel: dateLabel(device.pairedAt),
    revokedAtLabel: dateLabel(device.revokedAt),
  };
}

/** Filas ordenadas: activos primero; dentro de cada grupo, el más reciente emparejado primero. */
export function toAttendanceDeviceRows(
  devices: readonly AttendanceDeviceResponse[], sections: readonly SectionResponse[], period: PeriodContext = NO_PERIOD_CONTEXT,
): AttendanceDeviceRow[] {
  const labels = toSectionLabels(sections);
  const byId = new Map(sections.map(section => [section.id, section]));
  const time = (device: AttendanceDeviceResponse) => { const t = Date.parse(device.pairedAt); return Number.isNaN(t) ? 0 : t; };
  return [...devices]
    .sort((a, b) => Number(b.state === 'ACTIVE') - Number(a.state === 'ACTIVE') || time(b) - time(a) || b.id - a.id)
    .map(device => toAttendanceDeviceRow(device, labels, byId, period));
}

/** Cantidad de dispositivos activos de una sección, para el aviso no bloqueante antes de emparejar otro. */
export function activeDevicesInSection(rows: readonly AttendanceDeviceRow[], sectionId: number): number {
  return rows.filter(row => row.isActive && row.sectionId === sectionId).length;
}
