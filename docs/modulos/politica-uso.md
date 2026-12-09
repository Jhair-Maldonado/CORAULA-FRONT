# Módulo Política de uso (personal)

## Objetivo
Pantalla obligatoria de aceptación de la política de uso para ADMINISTRADOR, DIRECTIVO y DOCENTE (FRONT #200, RFC-027; exigida por el servidor desde BACK #203, FRONT #224). Apoderado y alumno nunca la ven.

## Rutas
- `/politica-de-uso` -> aceptación obligatoria; con la aceptación pendiente es la única ruta que se renderiza.

## Componentes principales
- `feature/login/politica/aceptacionPolitica.tsx`: texto en zona con scroll, casilla «He leído y acepto», «Aceptar y continuar» y «Cerrar sesión».
- `src/components/UsagePolicyGate.tsx`: escudo global montado en `layout.tsx`, dentro de `PasswordChangeGate`. Para el personal sin pendiente guardado muestra el cargador hasta la primera respuesta de `GET /v1/me/usage-policy` (tope `API_TIMEOUT`).

## Estado/contexto
`AuthContext.usagePolicyPending` (`{version}` o null), `usagePolicyChecking` (espera inicial del GET), `refreshUsagePolicy()` y `completeUsagePolicy()`. Persistencia en `localStorage['usagePolicyPending']` con el hash SHA-256 del `sub` del JWT (`subHash`).

## Servicios
- `usagePolicyService.accept(version)`: `POST /v1/me/usage-policy/acceptance` con `{version}` (no vacía, hasta 64). 200 `{version, acceptedAt}` idempotente.
- `usagePolicyService.getStatus({signal})`: `GET /v1/me/usage-policy` -> `{currentVersion, accepted, acceptedAt|null}` (roles ADMINISTRADOR, DIRECTIVO, DOCENTE). Valida la forma (versión 1–64, `accepted` booleano, `acceptedAt` texto o null) y lanza si no coincide. 403 `PASSWORD_CHANGE_REQUIRED` con la contraseña pendiente; 403 sin código para apoderado y alumno.
- 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED` (BACK #203): toda petición del personal sin aceptación. `httpClient` despacha `auth:usage-policy-required` (sin el `message`) y no navega; redirigen `UsagePolicyGate` y `AuthGuard`. Exentas en el servidor: GET/POST `/v1/me/usage-policy` y subrutas, login, logout, change-password y `/actuator/health`. 503 `USAGE_POLICY_UNAVAILABLE` (fallo de BD) solo se trata como fallo del GET: se conserva lo guardado.
- Errores del POST: 400; 401 y 403 sin `code`; 403 `PASSWORD_CHANGE_REQUIRED` (lo atiende el escudo existente); 409 `USAGE_POLICY_VERSION_MISMATCH`. `usagePolicyAdapter` los traduce a mensajes propios sin repetir el texto del servidor.

## Origen de cada dato (R3)
| Elemento de la UI | Origen |
|---|---|
| Texto de la política (título, subtítulo, secciones, listas) | Catálogo local por versión: `src/content/politicaUso.ts` |
| Versión a mostrar y aceptar | `usagePolicyVersion` del login o `currentVersion` de `GET /v1/me/usage-policy`, guardada en el pendiente |
| Obligación de aceptar | `usagePolicyAcceptanceRequired` del login o `accepted` de `GET /v1/me/usage-policy` (también cuando llega el 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED`) |
| Estado tras recargar o cambiar la contraseña | `GET /v1/me/usage-policy`; el almacenamiento local es solo respaldo |
| Registrar la aceptación | `POST /v1/me/usage-policy/acceptance` |

El backend no expone el texto de la política.

## Mocks
`mockAuth.ts`: el login del personal devuelve `usagePolicyAcceptanceRequired: true` hasta que su correo acepta (aceptaciones en memoria en `MockStore.usagePolicyAcceptances`: cada sesión del navegador la vuelve a pedir); apoderado y alumno, `false`. La versión simulada es `v1`. `GET /v1/me/usage-policy` responde `{currentVersion, accepted, acceptedAt}` según esas aceptaciones. El personal sin aceptación recibe 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED` en toda ruta autenticada no exenta (las mismas exenciones del backend); el cambio de contraseña devuelve el estado real de la política. El POST responde 400, 409 con `code` e idempotencia con el mismo `acceptedAt`.

## Decisiones técnicas
- DECISION(#200) D1: el texto vive en el frontend, versionado por clave del catálogo; el backend solo registra la versión aceptada. Una versión sin texto muestra un error bloqueante con solo «Cerrar sesión» y no envía el POST.
- DECISION(#200) D2: el pendiente se persiste en `localStorage` con el hash del `sub` (no el correo en claro; SECURITY: no es un secreto) para sobrevivir a la recarga (el JWT no lleva la política); otra cuenta en el mismo navegador no hereda el bloqueo.
- DECISION(#200) D3 (actualizada por #224): el bloqueo es del servidor (BACK #203) y la interfaz es una capa más; el almacenamiento local queda como respaldo cuando el GET falla.
- DECISION(#200) D4: no se obliga a recorrer el texto hasta el final; basta marcar la casilla. El mock guarda las aceptaciones en memoria.
- La línea oficial «Versión v1 · Vigente desde el 08/12/2026» se muestra como subtítulo del documento y no se repite aparte.
- SECURITY: sin `sub` en el JWT y con política pendiente, `login()` falla cerrado (invalida la sesión). Con el POST en vuelo, un cierre de sesión impide completar la política y navegar, y «Cerrar sesión» se deshabilita mientras se envía.
- La pantalla va envuelta en `<main>` (el layout raíz no tiene otro).
- Orden: contraseña, política, portal. DECISION(#224): `PASSWORD_CHANGE_REQUIRED` tiene prioridad (también en el servidor, filtro anterior): con la contraseña pendiente no se consulta el GET ni se redirige a la política; tras el token nuevo sí.
- DECISION(#224) rehidratación: un efecto de `AuthProvider` (no `validateSession`) consulta `GET /v1/me/usage-policy` para el personal con la contraseña al día. `accepted=false` deja el pendiente con `currentVersion` y lo persiste; `accepted=true` lo limpia. Cualquier fallo (red, tiempo, 5xx, 503, 403 sin código, cuerpo inválido) conserva lo guardado. El 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED` marca el pendiente (con la versión guardada o vacía) y lanza esa misma consulta, deduplicada: varios 403 simultáneos producen un solo GET.
- DECISION(#224) carreras: la respuesta solo se aplica si coincide el token del estado y de `localStorage`, la sesión sigue autenticada, no hay cierre en curso y es la última consulta; `invalidateSession`, `login` y la limpieza del efecto invalidan la anterior (con `AbortController`).
- DECISION(#224) D1: el personal sin pendiente guardado ve el cargador hasta la primera respuesta del GET (tope `API_TIMEOUT`); al vencer el tope se usa el respaldo y se cancela la consulta (el siguiente 403 vuelve a consultar); si falla también. Un JWT del personal sin `sub` (o ilegible) no consulta y usa el respaldo de inmediato. `AuthGuard` y `GuestGuard` no redirigen mientras tanto.
- DECISION(#224) D2: si el 403 llegó y el GET falló, el pendiente queda sin versión (no se persiste) y la pantalla muestra «Reintentar» (`refreshUsagePolicy()`, deshabilitado con «Consultando…» y `aria-busy` mientras la consulta está en vuelo) en lugar del error bloqueante de versión sin texto. Mientras la primera consulta sigue en vuelo (`usagePolicyFetching`) muestra el cargador, no el aviso. Ese pendiente sin versión solo vive en memoria: `validateSession` lo conserva mientras el token no cambie (un cambio de ruta o un evento `storage` no lo borra) y, al recargar, el GET vuelve a decidir.
- SECURITY(#224): `completeUsagePolicy()` cancela la consulta en vuelo, así un `accepted=false` tardío no reimpone el pendiente. El evento del 403 lleva solo el SHA-256 del token de la petición (`detail.tokenHash`); el oyente lo descarta si no coincide con el token vigente (403 tardío de otra cuenta).
- DECISION(#224) D4: `GET /v1/me/usage-policy` se agrega a `ACTION_ENDPOINTS['usagePolicy.accept']` y a `tests/fixtures/permisos-matriz.yaml` (copia de la matriz del backend @ 5811a18); `isForbidden` excluye el 403 de la política.

## Limitación conocida (SECURITY): resuelta por BACK #203
Resuelta por BACK #203 (filtro `UsagePolicyRequiredFilter`, Jhair-Maldonado/coraula-backend#203): el servidor responde 403 `USAGE_POLICY_ACCEPTANCE_REQUIRED` a todo el personal sin aceptación. La interfaz ya no es la única barrera.

## Riesgos residuales
- B3: si el GET falla y no hay nada guardado, tras `API_TIMEOUT` la interfaz muestra el portal sin datos porque el servidor sigue bloqueando (falla cerrado en el servidor); el siguiente 403 vuelve a abrir el flujo.
- B4: el 503 `USAGE_POLICY_UNAVAILABLE` no tiene manejo propio y el GET exento puede fallar con el error genérico del backend; el frontend lo trata como cualquier fallo del GET (conserva lo guardado).
- I2: diferencias conocidas del mock: evalúa rol antes que política, las rutas exentas no se filtran por método y no simula el 503.

## Pendientes
- [x] BACK #203: exigir la aceptación del lado del servidor (hecho; FRONT #224).
- [ ] Al publicar una versión nueva, añadir su entrada al catálogo antes de que el backend la declare vigente.
