# Módulo Política de uso (personal)

## Objetivo
Pantalla obligatoria de aceptación de la política de uso para ADMINISTRADOR, DIRECTIVO y DOCENTE (FRONT #200, RFC-027). Apoderado y alumno nunca la ven.

## Rutas
- `/politica-de-uso` -> aceptación obligatoria; con la aceptación pendiente es la única ruta que se renderiza.

## Componentes principales
- `feature/login/politica/aceptacionPolitica.tsx`: texto en zona con scroll, casilla «He leído y acepto», «Aceptar y continuar» y «Cerrar sesión».
- `src/components/UsagePolicyGate.tsx`: escudo global montado en `layout.tsx`, dentro de `PasswordChangeGate`.

## Estado/contexto
`AuthContext.usagePolicyPending` (`{version}` o null) y `completeUsagePolicy()`. Persistencia en `localStorage['usagePolicyPending']` con el hash SHA-256 del `sub` del JWT (`subHash`).

## Servicios
- `usagePolicyService.accept(version)`: `POST /v1/me/usage-policy/acceptance` con `{version}` (no vacía, hasta 64). 200 `{version, acceptedAt}` idempotente.
- Errores: 400; 401 y 403 sin `code`; 403 `PASSWORD_CHANGE_REQUIRED` (lo atiende el escudo existente); 409 `USAGE_POLICY_VERSION_MISMATCH`. `usagePolicyAdapter` los traduce a mensajes propios sin repetir el texto del servidor.

## Origen de cada dato (R3)
| Elemento de la UI | Origen |
|---|---|
| Texto de la política (título, subtítulo, secciones, listas) | Catálogo local por versión: `src/content/politicaUso.ts` |
| Versión a mostrar y aceptar | `usagePolicyVersion` del login (`LoginResponse`), guardada en el pendiente |
| Obligación de aceptar | `usagePolicyAcceptanceRequired` del login |
| Registrar la aceptación | `POST /v1/me/usage-policy/acceptance` |

El backend no expone el texto ni un GET de estado.

## Mocks
`mockAuth.ts`: el login del personal devuelve `usagePolicyAcceptanceRequired: true` hasta que su correo acepta (aceptaciones en memoria en `MockStore.usagePolicyAcceptances`: cada sesión del navegador la vuelve a pedir); apoderado y alumno, `false`. La versión simulada es `v1`. El POST responde 400, 409 con `code` e idempotencia con el mismo `acceptedAt`.

## Decisiones técnicas
- DECISION(#200) D1: el texto vive en el frontend, versionado por clave del catálogo; el backend solo registra la versión aceptada. Una versión sin texto muestra un error bloqueante con solo «Cerrar sesión» y no envía el POST.
- DECISION(#200) D2: el pendiente se persiste en `localStorage` con el hash del `sub` (no el correo en claro; SECURITY: no es un secreto) para sobrevivir a la recarga (el JWT no lleva la política); otra cuenta en el mismo navegador no hereda el bloqueo.
- DECISION(#200) D3: el bloqueo es solo de interfaz (ver limitación).
- DECISION(#200) D4: no se obliga a recorrer el texto hasta el final; basta marcar la casilla. El mock guarda las aceptaciones en memoria.
- La línea oficial «Versión v1 · Vigente desde el 08/12/2026» se muestra como subtítulo del documento y no se repite aparte.
- SECURITY: sin `sub` en el JWT y con política pendiente, `login()` falla cerrado (invalida la sesión). Con el POST en vuelo, un cierre de sesión impide completar la política y navegar, y «Cerrar sesión» se deshabilita mientras se envía.
- La pantalla va envuelta en `<main>` (el layout raíz no tiene otro).
- Orden: contraseña, política, portal.

## Limitación
SECURITY: el backend no exige la aceptación ni bloquea otras APIs; quien llame a la API directamente la omite. TODO(BACK #203): exigirla del lado del servidor (GET /me/usage-policy y filtro análogo a PASSWORD_CHANGE_REQUIRED). Seguimiento en Jhair-Maldonado/coraula-backend#203.

## Pendientes
- [ ] BACK #203: exigir la aceptación del lado del servidor (ver limitación).
- [ ] Al publicar una versión nueva, añadir su entrada al catálogo antes de que el backend la declare vigente.
