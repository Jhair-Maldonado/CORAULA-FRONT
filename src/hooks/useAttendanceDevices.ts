'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_PERIOD_CONTEXT, toAttendanceDeviceRows, toSectionOptions, type AttendanceDeviceRow, type PeriodContext } from '@/adapters/attendanceDevicesAdapter';
import { FORBIDDEN_ACTION_MESSAGE } from '@/config/permissions';
import { attendanceDeviceErrorMessage, attendanceDeviceHttpStatus, attendanceDevicesService } from '@/services/admin/attendanceDevicesService';
import { academicPeriodsService } from '@/services/admin/academicPeriodsService';
import { defaultAcademicPeriod } from '@/services/admin/dailyAttendanceService';
import { sectionsService } from '@/services/admin/sectionsService';
import type { SectionResponse } from '@/types/sectionApi';

/** Resultado de emparejar. SECURITY: `token` solo viaja hasta el modal de un solo uso; el hook no lo conserva. */
export type PairOutcome = { ok: true; token: string; deviceName: string } | { ok: false; message: string };
/** Resultado de revocar: `message` es un texto apto para mostrar y nunca viene del backend. */
export type RevokeOutcome = { ok: true } | { ok: false; message: string };

export interface UseAttendanceDevices {
  /** Hay una consulta en curso (la primera carga o una actualización). */
  loading: boolean;
  /** Consulta en curso sin datos previos que mostrar (primera carga o tras un error). */
  initialLoading: boolean;
  error: string | null;
  /** El backend respondió 403: se muestra el estado de acceso denegado. */
  forbidden: boolean;
  rows: AttendanceDeviceRow[] | null;
  sectionOptions: Array<{ value: number; label: string }>;
  /** Aviso si no se pudieron cargar las secciones: la tabla funciona, pero no se puede emparejar. */
  sectionsNotice: string | null;
  /** Vuelve a consultar (botón «Actualizar» y «Reintentar»). No hay sondeo automático. */
  reload: () => void;
  pair: (sectionId: number, name: string) => Promise<PairOutcome>;
  revoke: (id: number) => Promise<RevokeOutcome>;
}

type Result = { key: number; rows?: AttendanceDeviceRow[]; sections?: SectionResponse[]; period?: PeriodContext; sectionsFailed?: boolean; error?: string; status?: number };

/**
 * Estado de la vista «Dispositivos de asistencia» (FRONT #184). Carga dispositivos y secciones en paralelo, cancela las consultas
 * obsoletas y recarga tras emparejar o revocar. Sin `canManage` no llama a ningún servicio. Los candados síncronos impiden un segundo
 * envío antes de que React deshabilite el botón.
 */
export function useAttendanceDevices(canManage: boolean): UseAttendanceDevices {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const pairingRef = useRef(false);
  const revokingRef = useRef(false);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    // El servicio de secciones no admite `signal`: la respuesta de una consulta obsoleta se descarta con `aborted`.
    Promise.allSettled([attendanceDevicesService.list(controller.signal), sectionsService.list(), academicPeriodsService.list()]).then(([devices, sections, periods]) => {
      if (controller.signal.aborted) return;
      if (devices.status === 'rejected') {
        setResult({ key: revision, error: attendanceDeviceErrorMessage(devices.reason), status: attendanceDeviceHttpStatus(devices.reason) });
        return;
      }
      const loaded = sections.status === 'fulfilled' ? sections.value : [];
      // Periodo vigente (o el activo que empezó último), como en la bandeja de incidencias. Sin periodos, no se ofrecen secciones.
      const current = periods.status === 'fulfilled' ? defaultAcademicPeriod(periods.value) : undefined;
      const period: PeriodContext = periods.status === 'fulfilled'
        ? { currentId: current?.id ?? null, names: new Map(periods.value.map(p => [p.id, p.name])) }
        : NO_PERIOD_CONTEXT;
      setResult({
        key: revision, rows: toAttendanceDeviceRows(devices.value, loaded, period), sections: loaded, period,
        sectionsFailed: sections.status === 'rejected' || period.currentId === null,
      });
    });
    return () => controller.abort();
  }, [canManage, revision]);

  const reload = useCallback(() => setRevision(n => n + 1), []);

  const pair = useCallback(async (sectionId: number, name: string): Promise<PairOutcome> => {
    if (!canManage) return { ok: false, message: FORBIDDEN_ACTION_MESSAGE };
    if (pairingRef.current) return { ok: false, message: 'Ya se está emparejando un dispositivo.' };
    pairingRef.current = true;
    try {
      const created = await attendanceDevicesService.pair({ sectionId, name });
      reload();
      return { ok: true, token: created.deviceToken, deviceName: created.device.name };
    } catch (error) {
      // SECURITY: solo el mensaje propio; ni el error original ni el cuerpo de la respuesta salen de aquí.
      return { ok: false, message: attendanceDeviceErrorMessage(error, 'pair') };
    } finally {
      pairingRef.current = false;
    }
  }, [canManage, reload]);

  const revoke = useCallback(async (id: number): Promise<RevokeOutcome> => {
    if (!canManage) return { ok: false, message: FORBIDDEN_ACTION_MESSAGE };
    if (revokingRef.current) return { ok: false, message: 'Ya se está revocando un dispositivo.' };
    revokingRef.current = true;
    try {
      await attendanceDevicesService.revoke(id);
      reload();
      return { ok: true };
    } catch (error) {
      // Un 404 significa que el dispositivo ya no existe: se recarga para reflejarlo.
      if (attendanceDeviceHttpStatus(error) === 404) reload();
      return { ok: false, message: attendanceDeviceErrorMessage(error, 'revoke') };
    } finally {
      revokingRef.current = false;
    }
  }, [canManage, reload]);

  const loading = canManage && result?.key !== revision;
  const current = result && result.key === revision ? result : null;
  const stale = result && !current && !result.error ? result : null;
  const shown = current ?? stale;
  const sections = shown?.sections ?? [];
  return {
    loading,
    initialLoading: loading && !shown?.rows,
    error: current?.error ?? null,
    forbidden: current?.status === 403,
    rows: shown?.rows ?? null,
    sectionOptions: toSectionOptions(sections, shown?.period),
    sectionsNotice: shown?.sectionsFailed ? 'No se pudieron cargar las secciones o el periodo vigente; no se puede emparejar un dispositivo hasta actualizar.' : null,
    reload,
    pair,
    revoke,
  };
}
