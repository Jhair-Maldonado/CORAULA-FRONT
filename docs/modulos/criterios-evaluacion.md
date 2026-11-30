# Criterios de evaluación (admin, detalle del curso)

## Objetivo
Alta y edición de los criterios de evaluación de un curso y periodo desde el detalle del curso (`courseCriteria.tsx` y `criterionFormPanel.tsx`).

## Servicios
- `evaluationService.createCriterion(courseId, input, idempotencyKey)`: `POST /v1/management/courses/{courseId}/evaluation-criteria` con el header `Idempotency-Key`.
- `evaluationService.updateCriterion(id, patch)`: `PATCH /v1/management/evaluation-criteria/{id}`. **No** acepta `Idempotency-Key`.
- `criterionSaveError(error, operation)`: traduce el fallo a `{kind, text}`.

## Reglas (FRONT #166)
- **Clave de idempotencia** (`src/lib/criterionIdempotency.ts`): un UUID atado a la huella del cuerpo (nombre, descripción, orden, tipo y periodo, normalizados). Un reintento con el mismo cuerpo reutiliza la clave; si el usuario cambia el cuerpo se genera otra. Se descarta tras una respuesta definitiva y se conserva cuando el resultado es incierto.
- **Resultado incierto:** un alta sin respuesta (timeout, `ERR_NETWORK`) o un 409 `IDEMPOTENCY_KEY_IN_PROGRESS` muestra un aviso honesto («Puede que el criterio ya se haya guardado») con «Actualizar lista». Nunca «No se pudo conectar». No hay reintentos automáticos.
- **422 `IDEMPOTENCY_KEY_REUSED`:** se regenera la clave y se pide actualizar la lista.
- **409 `CRITERION_NAME_DUPLICATE`** (alta y edición): el mensaje del backend se muestra junto al campo Nombre con `aria-invalid` y `aria-describedby`. El 409 de orden duplicado no trae `code` y va al error general.
- **Recálculo en segundo plano:** una nota fija bajo el título y en el aviso de éxito explica que los promedios pueden tardar unos minutos en reflejar el cambio.
- Tras recargar con el alta abierta, el orden se recalcula (máximo + 1) solo si el usuario no lo editó.

## MOCK
`POST` replica el contrato: misma clave y mismo cuerpo, 200 con el mismo criterio; otro cuerpo, curso o periodo, 422; formato inválido, 400; nombre duplicado entre criterios activos (sin distinguir mayúsculas), 409 en POST y PATCH.
