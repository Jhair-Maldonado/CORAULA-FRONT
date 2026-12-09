# Administrador · Egreso de 5.º de secundaria

## Objetivo
Pantalla «Egreso de 5.º de secundaria» del portal de Dirección (FRONT #202). El ADMINISTRADOR revisa una vista previa del lote de alumnos que egresan al terminar un periodo, finaliza las matrículas pendientes que lo impiden y confirma el egreso de todo el lote. Contrato: PR BACK #185 (issue #145), `docs/student-graduation.md` del backend. DIRECTIVO, DOCENTE, APODERADO y ESTUDIANTE no la ven ni la consultan.

## Rutas
- `/administrador/periodos/[periodId]/egreso` -> `src/app/administrador/(academico)/periodos/[periodId]/egreso/page.tsx`. Server Component: en Next 16 `params` es una promesa, se espera con `await` y solo se pasa a la vista un entero positivo (si no lo es, muestra «El periodo académico indicado no es válido.»).
- Se llega desde el botón «Egreso de 5.º» de cada fila de `/administrador/periodos`, visible solo con `useCan('student.graduate')`. No hay ítem de sidebar.

## Componentes principales
Carpeta `feature/admin/vistas/(academico)/periodos/egreso/`:
- `vistaEgreso`: `useCan('student.graduate')` antes de cualquier retorno; sin permiso no hay peticiones. Estados: carga, vacío, error con «Reintentar», 403, 404 del periodo (con enlace a Periodos), listo, ambiguo y completado.
- `GraduationConfirmDialog`: advertencia de irreversibilidad, número de alumnos a escribir y casilla.
- `ExcludedStudents`: excluidos de 5.º con su motivo, «Finalizar matrícula» y «Finalizar todas las pendientes (N)».
- `CompletionConfirmDialog` y `CompletionStatus`: confirmación sí/no y avance (`aria-live`) / resultado de la finalización.

## Estado/contexto
- `useStudentGraduation(periodId)` (`src/hooks/useStudentGraduation.ts`): fases `loading`, `ready`, `confirming`, `done` y `ambiguous`; cancela la consulta anterior (AbortController) y bloquea el envío con `useRef`.
- `useEnrollmentCompletion()` (`src/hooks/useEnrollmentCompletion.ts`): una finalización a la vez, lote secuencial y desmontaje seguro.

## Servicios
- `studentGraduationService.preview(id, signal)`: `POST /v1/management/academic-periods/{id}/graduation/preview`, sin cuerpo.
- `studentGraduationService.confirm(id, enrollmentIds)`: `POST .../graduation/confirm` con `{enrollmentIds}`. Exige que `graduated` y `alreadyGraduated` juntos sean exactamente lo enviado.
- `enrollmentsService.complete(studentId, enrollmentId)`: `PATCH /v1/management/students/{studentId}/enrollments/{enrollmentId}/complete`, sin cuerpo.
- `studentGraduationErrors`: causa del fallo por `code` + estado HTTP; textos fijos, nunca el `message` del backend. `enrollmentCompleteErrorMessage`: por estado HTTP (el backend no envía `code` en ese endpoint).
- `studentGraduationAdapter` (puro): filas, motivos, fechas es-PE y resultado.

## Integración backend
Acciones de UI (`src/config/permissions.ts`, roles = matriz): `student.graduate` [ADMINISTRADOR] con los dos POST y `enrollment.complete` [ADMINISTRADOR] con el PATCH.

Contrato verificado en `develop` (bf0ff4a): `PATCH .../complete` responde 200 con el detalle de la matrícula (`EnrollmentDetailResponse`), sin cuerpo en la solicitud; solo desde matrícula ACTIVE; 404 (alumno o matrícula) y 409 (ajena al alumno o no ACTIVE) sin `code`.

| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Nombre del alumno | `fullName` («Nombre no disponible» si es nulo) | `POST .../graduation/preview` |
| Sección «5.º B» | `grade` + `section` | ídem |
| «Se egresará» | pertenece a `candidates` | ídem |
| Motivo de exclusión | `excluded[].exclusionReason` traducido («Motivo no disponible» si es desconocido) | ídem |
| Cifra a escribir y encabezado | alumnos distintos (`studentId`) de `candidates`, con «(M matrículas)» si difiere | ídem |
| «N matrículas de otros grados (o sin motivo reconocido) no participan» | conteo de `excluded` con `NOT_FIFTH_SECONDARY` o con un motivo desconocido; DECISION(#202) de privacidad: solo se nombra a quien un motivo conocido identifica como de 5.º de secundaria | ídem |
| Botón «Confirmar egreso» | `canConfirm` | ídem |
| Fecha final del periodo en el aviso | `endDate` | `GET /v1/management/academic-periods/{id}` (si falla, el aviso no lleva fecha) |
| «Egresado el …; el apoderado puede consultar hasta …» | `graduationDate`, `accessUntil` (es-PE), unidos a la vista previa por `enrollmentId` | `POST .../graduation/confirm` |
| «Ya había egresado» | `alreadyGraduated` | ídem |
| «Omitido: motivo» | excluidos de 5.º de la vista previa | `POST .../graduation/preview` |
| «Finalizar matrícula» / «Finalizar todas las pendientes» | filas con `ENROLLMENT_NOT_COMPLETED` | `PATCH .../complete` |

Errores de egreso (`{error, message, code}`):

| Situación | Efecto en la pantalla |
|---|---|
| 409 `GRADUATION_PERIOD_NOT_ENDED` | cierra el diálogo, avisa y recarga la vista previa |
| 409 `GRADUATION_CANDIDATES_CHANGED`, 400 `VALIDATION_ERROR`, 404 `ENROLLMENT_NOT_FOUND` | descarta la vista previa, avisa «La lista cambió; revisa la nueva vista previa», pide una nueva y no reenvía |
| 404 `ACADEMIC_PERIOD_NOT_FOUND` | «El periodo académico ya no existe» con enlace a Periodos |
| 403 | «No tienes permiso para esta acción.» |
| Sin respuesta, 5xx o respuesta que no coincide con lo enviado | estado ambiguo: solo «Verificar estado» (repite la vista previa) |

## Mocks temporales
`src/mocks/http/fixtures/egreso.ts` y `shared.ts` (`store.graduation`): periodo «Año escolar 2025» (terminado e inactivo, id 2) con candidatos, un alumno con dos matrículas, tres matrículas sin finalizar, un excluido por cada motivo y filas de otros grados. Las tres rutas son solo ADMINISTRADOR; replican 400/404/409 del backend. El periodo vigente (id 1) no ha terminado: su `canConfirm` es falso. Nombres ficticios. El `PATCH .../complete` del mock solo conoce las matrículas de `store.graduation`; para cualquier otra responde 404.

## Decisiones técnicas
- DECISION(#202) D1: se egresa el lote completo de candidatos; no hay selección individual (el backend tampoco agrega ids no enviados).
- DECISION(#202) D2: el diálogo exige escribir el número de alumnos afectados y marcar «Entiendo que el egreso es irreversible». El egreso deshabilita la cuenta del alumno; el apoderado principal conserva un mes calendario inclusivo de lectura de asistencia histórica y libretas publicadas (`docs/student-graduation.md`).
- DECISION(#202) D3: ruta propia por periodo (patrón de `secciones/[sectionId]`) con acceso desde Periodos; sin ítem de sidebar.
- DECISION(#202) D4: el MOCK usa un periodo ya terminado con su propio conjunto de egreso.
- DECISION(#202) finalización de matrículas: se hace desde esta pantalla porque el egreso exige matrículas FINALIZADAS. El lote es secuencial, se detiene en el primer fallo y no se puede lanzar dos veces; mientras hay una finalización en curso no se abre la confirmación del egreso.
- Un fallo con resultado desconocido nunca se reintenta solo.

## Riesgos y pendientes
- La vista previa no reserva candidatos: entre la vista previa y la confirmación todo puede cambiar; el backend revalida y revierte el lote con 409.
- El backend no distingue las causas del 409 al finalizar una matrícula: el texto es genérico.
- Con una finalización en lote interrumpida (cierre de la pestaña) las matrículas ya finalizadas quedan finalizadas; basta actualizar la vista previa.
- Egresar no desactiva el periodo ni completa matrículas (decisión del backend).
