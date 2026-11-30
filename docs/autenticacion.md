# Autenticación y Flujos de Acceso

Este documento detalla cómo se gestiona y orquesta la identidad, seguridad y roles en el frontend de CORAULA.

## Mapa de Autenticación y Roles

El inicio de sesión y direccionamiento se organiza a través del **BackendRole**.
No se utilizan roles ficticios ni administrativos intermedios en el frontend (ej. SUPERADMIN fue retirado de la UI principal).

| BackendRole     | Portal de Login Público    | Dashboard Asignado (Home)  |
|-----------------|----------------------------|----------------------------|
| ADMINISTRADOR   | `/security`                | `/administrador`           |
| DIRECTIVO       | `/security`                | `/administrador`           |
| DOCENTE         | `/login`                   | `/docente`                 |
| ESTUDIANTE      | `/login`                   | `/alumno`                  |
| APODERADO       | `/login`                   | `/padre`                   |

Las pantallas `/docente/login` y `/alumno/login` se retiraron (FRONT #32, #170): ambas rutas responden con un redirect 307 (no permanente) a `/login`, que enruta por rol con `portalPathForRole`. Los portales `/alumno` y `/docente` sin JWT del rol correspondiente envían a `/login`.

**Nota Visual sobre Query Params:**
Las URLs del tipo `/security?rol=docente` o `/login?rol=estudiante` se usan única y exclusivamente para entregar contexto visual a la interfaz pública del formulario. **La autorización real proviene siempre del JWT decodificado por `AuthContext`.** Jamás se debe utilizar el query parameter para tomar decisiones de seguridad.

## Flujos de Seguridad y Componentes

### 1. El Proveedor (`AuthContext.tsx`)
Maneja cuatro variables reactivas globales:
- `token` (String / Null)
- `role` (BackendRole / Null)
- `sessionValid` (Boolean)
- `status` ('loading' | 'authenticated' | 'unauthenticated')

El contexto extrae dinámicamente la propiedad de expiración (`exp`) del JWT mediante la librería `jwt-decode`. Este token se sincroniza de manera automática con `localStorage`. Un JWT caducado desata un `invalidateSession()`.

### 2. Multi-Tab (Sincronización por Storage)
Gracias al `window.addEventListener('storage', ...)` implementado en el Contexto, la sesión se sincroniza bidireccionalmente entre todas las pestañas abiertas. Un inicio o cierre de sesión en una pestaña se refleja de inmediato en las demás.

### 3. Expulsiones desde la red (Errores HTTP)
`httpClient.ts` emite el evento `auth:unauthorized` a `AuthContext` ante un **401** de una petición con `Authorization` (no del login ni del propio logout). El evento lleva `detail: { code }`: solo el código del backend, nunca el `message`.
- **401 con `code: 'SESSION_REVOKED'`:** otra sesión del mismo usuario revocó el token. `AuthContext` lee el rol guardado ANTES de invalidar, deja un aviso de un solo uso (`src/utils/authNotice.ts`, `sessionStorage` `coraula:auth-notice`, solo un tipo de lista blanca) e invalida y redirige: personal (ADMINISTRADOR, DIRECTIVO, DOCENTE) a `/login/security/administrador`; apoderado y estudiante a `/login`. Ambos logins muestran el aviso una sola vez (`useAuthNotice`). No llama al logout del backend.
- **401 sin `code`** (firma inválida o token vencido): cierra la sesión local sin aviso.
- **503 `AUTHENTICATION_UNAVAILABLE`, 403 y 423:** no cierran la sesión; cada vista muestra su mensaje.

### 4. Rutas Privadas (`AuthGuard.tsx`)
El `AuthGuard` bloquea todo renderizado bajo rutas privadas. 
Las reglas que sigue:
- Verifica que el estado de AuthContext sea `authenticated`. Sin sesión redirige al login institucional si la ruta es `/administrador*` o `/docente*` (`loginPathForPathname`) y a `/login` en el resto.
- Realiza una validación cruda contra `localStorage` mediante `isSessionPhysicallyValid()` para garantizar que la sesión no es un estado "fantasma" de React (por un bug o mal uso).
- Intercepta el evento `pageshow` del Back-Forward Cache (BFCache). Si el usuario cerró sesión y luego usó la flecha "Atrás" del navegador, el `pageshow` detectará un token faltante y recargará la ventana de forma severa para demoler la persistencia.

### 5. Rutas Públicas (`GuestGuard.tsx`)
Los portales `/login` y `/security` están fuertemente custodiados por `GuestGuard`. Si un usuario que ya cuenta con un token de sesión funcional navega intencionalmente hacia estos portales, el GuestGuard intercepta el proceso y los lanza silenciosa y automáticamente hacia su Dashboard (`/administrador`, `/docente`, etc). Esto evita "paseos" ilícitos.

### 6. Destrucción Absoluta (Logout)
Ningún menú, cabecera ni barra lateral navega libremente hacia un destino público si se pretende cerrar sesión. La única forma válida de salir del sistema en todo el código fuente es importando y llamando al método `logout()` de `AuthContext`.
`logout()` mantiene la firma síncrona. Copia el token y limpia token y rol en el mismo clic; si el token estaba vigente, después llama a `POST /v1/auth/logout` con la copia en una cabecera Authorization explícita (timeout de 5 s; con el adaptador real usa `fetch` con `keepalive`; revoca solo el token en uso) y, falle o no la red, hace `window.location.replace('/')`, lo que garantiza el desmontaje del Router Cache de Next.js. Sin token o con el token expirado no llama al backend. Un `useRef` evita ejecuciones dobles (doble clic, Strict Mode) y silencia los 401 de otras peticiones mientras dura el cierre; `loggingOut` en el contexto deshabilita los botones y evita redirecciones duplicadas. El 401 del propio logout no dispara `auth:unauthorized`.

> Limitación de `keepalive` (SECURITY): la revocación viaja con `keepalive` para sobrevivir a la recarga, pero con un preflight CORS algunos navegadores pueden no enviarla. En ese caso queda solo el cierre local y el JWT sigue siendo válido en el backend hasta su `exp`. Pendiente: verificar en staging que el 204 llega al backend. El interceptor de `httpClient` respeta un `Authorization` explícito únicamente en `/v1/auth/logout`.
