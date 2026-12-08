'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isCancel } from 'axios';
import { toCourseCard, toMaterialRows, type CourseCard, type MaterialRow } from '@/adapters/studentMaterialsAdapter';
import {
  DOWNLOAD_POPUP_BLOCKED_MESSAGE, deliverToPendingTab, openPendingDownloadTab,
} from '@/lib/classMaterialsContract';
import { studentPortalService } from '@/services/student/studentPortalService';
import {
  studentMaterialsErrorMessage, studentMaterialsRequireReload, studentMaterialsService,
} from '@/services/student/studentMaterialsService';
import type { ClassMaterial } from '@/types/teacherMaterialsApi';
import { useStudentCard, type CardState } from './useStudentCard';

export interface StudentMaterialCourses {
  /** Tarjetas de curso: se muestran en cuanto llegan los cursos, sin esperar los conteos. */
  state: CardState<CourseCard[]>;
  /** Archivos publicados por curso. `undefined` = aún pendiente; `null` = esa consulta falló (la tarjeta no muestra insignia). */
  counts: Readonly<Record<number, number | null | undefined>>;
  /** Reintenta los cursos y, con ellos, todos los conteos. */
  reload: () => void;
}

/**
 * Cursos de la sección del alumno (`GET /v1/student/section-courses`) con el número de materiales de cada uno.
 * DECISION(#52): el backend no trae conteos; se pide un `list` por curso en paralelo y cada número aparece cuando llega su
 * respuesta. Un conteo fallido queda en `null` sin afectar a los demás. Los conteos se guardan por `sectionCourseId` mientras
 * la vista siga montada: un nuevo render no los vuelve a pedir; solo «Reintentar» los recarga. Todo se aborta al desmontar.
 */
export function useStudentMaterialCourses(): StudentMaterialCourses {
  const card = useStudentCard(true, 'sectionCourses', signal => studentPortalService.sectionCourses(signal));
  const [counts, setCounts] = useState<Record<number, number | null>>({});
  const settled = useRef(new Map<number, number | null>());
  const countsController = useRef<AbortController | null>(null);
  const data = card.state.status === 'ready' ? card.state.data : null;

  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    countsController.current = controller;
    for (const course of data) {
      const id = course.sectionCourseId;
      if (settled.current.has(id)) continue;
      studentMaterialsService.list(id, controller.signal).then(
        materials => { if (!controller.signal.aborted) { settled.current.set(id, materials.length); setCounts(prev => ({ ...prev, [id]: materials.length })); } },
        (error: unknown) => {
          if (controller.signal.aborted || isCancel(error)) return;
          settled.current.set(id, null);
          setCounts(prev => ({ ...prev, [id]: null }));
        },
      );
    }
    return () => controller.abort();
  }, [data]);

  const cardReload = card.reload;
  // Se aborta ANTES de limpiar: un conteo en vuelo no debe marcarse como resuelto después del reintento.
  const reload = useCallback(() => { countsController.current?.abort(); settled.current.clear(); setCounts({}); cardReload(); }, [cardReload]);
  const state = useMemo<CardState<CourseCard[]>>(
    () => (card.state.status === 'ready' ? { status: 'ready', data: card.state.data.map(toCourseCard) } : card.state),
    [card.state],
  );
  return { state, counts, reload };
}

export type StudentCourseMaterialsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** El curso no existe o no es de la matrícula del alumno: no se pidió ningún material. */
  | { status: 'notFound' }
  | { status: 'ready'; course: CourseCard; rows: MaterialRow[] };

export interface StudentCourseMaterials {
  state: StudentCourseMaterialsState;
  /** «Reintentar»: repite solo la consulta que falló. */
  reload: () => void;
  /** Recarga solo la lista de materiales (tras un 404 en la descarga). */
  reloadMaterials: () => void;
}

/**
 * Materiales publicados de un curso del alumno. Primero resuelve los cursos del alumno (nombre y docente); si
 * `sectionCourseId` es nulo o no está entre ellos no pide materiales (`notFound`).
 */
export function useStudentCourseMaterials(sectionCourseId: number | null): StudentCourseMaterials {
  const courses = useStudentCard(true, 'sectionCourses', signal => studentPortalService.sectionCourses(signal));
  const own = courses.state.status === 'ready' && sectionCourseId !== null
    ? courses.state.data.find(c => c.sectionCourseId === sectionCourseId) ?? null
    : null;
  const materials = useStudentCard<ClassMaterial[]>(
    own !== null, 'sectionCourses',
    signal => studentMaterialsService.list(sectionCourseId as number, signal),
    String(sectionCourseId),
    error => studentMaterialsErrorMessage(error, 'list'),
  );

  const coursesState = courses.state;
  const materialsState = materials.state;
  const state = useMemo<StudentCourseMaterialsState>(() => {
    if (coursesState.status !== 'ready') return coursesState;
    if (!own) return { status: 'notFound' };
    if (materialsState.status !== 'ready') return materialsState;
    return { status: 'ready', course: toCourseCard(own), rows: toMaterialRows(materialsState.data) };
  }, [coursesState, materialsState, own]);

  const reloadCourses = courses.reload;
  const reloadMaterials = materials.reload;
  const reload = useCallback(() => { (coursesState.status === 'error' ? reloadCourses : reloadMaterials)(); }, [coursesState.status, reloadCourses, reloadMaterials]);
  return { state, reload, reloadMaterials };
}

export interface StudentMaterialDownload {
  /** Clave del material cuya URL se está pidiendo; null si no hay descarga en curso. */
  busyKey: number | null;
  /** Mensaje de error de la última descarga; null si no hay. */
  message: string | null;
  /** Debe llamarse dentro del clic: la pestaña se abre de forma síncrona. */
  download: (materialId: number) => void;
}

/**
 * Descarga de un material: abre la pestaña en el clic (los bloqueadores de ventanas la permiten) y le entrega una URL
 * firmada nueva, que no se guarda en estado, DOM, caché ni registros. Con 404 se cierra la pestaña y `onStale` recarga la lista.
 */
export function useStudentMaterialDownload(sectionCourseId: number | null, onStale: () => void): StudentMaterialDownload {
  const [busyKey, setBusyKey] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const staleRef = useRef(onStale);
  useEffect(() => { staleRef.current = onStale; });

  const download = useCallback((materialId: number) => {
    if (busy.current || sectionCourseId === null) return;
    setMessage(null);
    const tab = openPendingDownloadTab();
    if (!tab) { setMessage(DOWNLOAD_POPUP_BLOCKED_MESSAGE); return; }
    busy.current = true;
    setBusyKey(materialId);
    deliverToPendingTab(tab, () => studentMaterialsService.downloadUrl(sectionCourseId, materialId)).then(
      () => undefined,
      (error: unknown) => {
        if (alive.current) setMessage(studentMaterialsErrorMessage(error, 'download'));
        if (studentMaterialsRequireReload(error)) staleRef.current();
      },
    ).finally(() => { busy.current = false; if (alive.current) setBusyKey(null); });
  }, [sectionCourseId]);

  return { busyKey, message, download };
}
