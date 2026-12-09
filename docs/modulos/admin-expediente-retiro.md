# Administrador · Expediente de retiro o traslado (PDF)

## Estado
**En pausa: falta el endpoint de historial de matrículas (D1=A).** Se adelantó todo lo que no depende de él (permiso, servicio, hook, botón, simulación y pruebas). El botón todavía NO está montado en la ficha del alumno.

## Objetivo
El ADMINISTRADOR descarga el expediente PDF de una matrícula retirada (retiro o traslado) desde la ficha del alumno (FRONT #203). Contrato: PR BACK #185 (issue #145), `docs/student-withdrawal-record.md` del backend. Los demás roles no ven el botón ni consultan el endpoint.

## Contrato (backend `develop`)
`GET /api/v1/management/students/{studentId}/enrollments/{enrollmentId}/withdrawal-record.pdf`, solo ADMINISTRADOR (matriz). Cada descarga se audita en el backend.

- 200 `application/pdf`, `Cache-Control: no-store`, `Content-Disposition: attachment; filename="expediente-retiro-{codigo-saneado}-{enrollmentId}.pdf"`.
- Disponible para una matrícula `WITHDRAWN` con `withdrawalDate`, aunque el alumno ya esté reincorporado. Una matrícula `COMPLETED` responde 409.
- Errores JSON aunque `Accept` sea PDF: 400 `VALIDATION_ERROR`; 401 y 403 sin `code`; 404 `STUDENT_NOT_FOUND`, `ENROLLMENT_NOT_FOUND`, `REPORT_NOT_FOUND`; 409 `WITHDRAWAL_RECORD_UNAVAILABLE`, `REPORT_NOT_PUBLISHED`; 500 `INTERNAL_ERROR` con `traceId` (no se muestra).

## Disponible hoy (R3)
| Elemento de la UI | Campo / origen | Endpoint |
|---|---|---|
| Botón «Descargar expediente de retiro» | permiso `enrollment.withdrawalRecord` [ADMINISTRADOR] | `GET .../withdrawal-record.pdf` |
| Nombre del archivo | `Content-Disposition` saneado; respaldo `expediente-retiro-{enrollmentId}.pdf` | ídem |
| Mensaje de error | `code` + estado HTTP, textos fijos | ídem |
| Id de la matrícula retirada | PENDIENTE: lo entregará `GET /api/v1/management/students/{studentId}/enrollments` (backend, sin issue todavía) | no existe |
| Etiqueta «Traslado» | PENDIENTE: `withdrawalReasonCode` si el backend lo expone en el historial | no existe |

El detalle del alumno (`GET .../students/{id}`) solo trae la matrícula ACTIVA: con una matrícula retirada `enrollmentId` y `enrollmentStatus` llegan en `null`, por eso la ficha no puede obtener el id retirado hoy.

## Componentes y capas
`vista → hook → adapter → service → tipos`:
- `WithdrawalRecordButton` (`feature/admin/vistas/(academico)/alumnos/components/`): presentacional; recibe `studentId`, `enrollmentId` y una etiqueta ya traducida (solo para lectores de pantalla). Visible con `useCan('enrollment.withdrawalRecord')`. Cargando: deshabilitado, «Generando expediente…», `aria-busy`. Error: `role="alert"` con «Reintentar».
- `useWithdrawalRecordDownload(studentId)` (`src/hooks/`): referencia síncrona anti doble clic, estado y error por matrícula, `AbortController` cancelado al desmontar (el abort no muestra error), sin permiso no hace nada.
- `withdrawalRecordService` (`src/services/admin/`): `download`, `withdrawalRecordErrorMessage`, `withdrawalRecordRequiresReload`. Tipos en `src/types/withdrawalRecordApi.ts`.
- `src/lib/pdfDownload.ts`: `withJsonErrorBody` y `pdfFileNameFromDisposition`, compartidos con las libretas (`guardianReportService` los reexporta).

## Simulación (MOCK)
`GET /v1/management/students/:studentId/enrollments/:enrollmentId/withdrawal-record.pdf` (solo ADMINISTRADOR) en `src/mocks/http/fixtures/admin.ts`, con PDF «MODO SIMULADO», `content-disposition` y `no-store`. 404 `ENROLLMENT_NOT_FOUND` si no existe o es de otro alumno; 409 `WITHDRAWAL_RECORD_UNAVAILABLE` si es la matrícula vigente. Datos ficticios: matrícula retirada 9101 de María Torres (59), motivo `TRANSFER`. El retiro simulado agrega su matrícula a `store.withdrawals`. El detalle y el listado de alumnos devuelven los campos de matrícula en `null` si la matrícula no está ACTIVA, como el backend.

## Decisiones
- DECISION(#203) D1=A: el id de la matrícula retirada viene del historial del backend; no se infiere ni se inventa un endpoint.
- DECISION(#203) D2: ante 404/409 del contrato el mensaje es «El expediente ya no está disponible para esta matrícula.» y `withdrawalRecordRequiresReload` indica recargar la ficha.
- DECISION(#203) D3: `withJsonErrorBody` y `pdfFileNameFromDisposition` se extrajeron a `src/lib/pdfDownload.ts` sin cambiar su comportamiento.
- DECISION(#203) D4: texto del botón «Descargar expediente de retiro».

## Para cerrar #203
- TODO(backend): crear y enlazar el issue del historial `GET .../students/{studentId}/enrollments` (marcado también en `perfilDelAlumno.tsx`, junto a «Matrícula actual»).
- Montar un `WithdrawalRecordButton` por matrícula retirada en el historial de la ficha, con su tipo, handler MOCK y adaptador.
- Etiqueta «Traslado» si llega `withdrawalReasonCode`.
- Capturas R12 (antes y después, `dev:mock`, 1440×900) y revisión.
