# Alumno: materiales de clase

## Objetivo
El alumno ve los materiales que sus docentes publican en cada curso de su sección y los descarga (FRONT #52, parte alumno; backend BACK #183, `StudentClassMaterialsController`). Solo lectura y descarga. Reemplaza los datos de demostración que tenían estas dos pantallas.

> Nota: el riesgo CAB P8 de `docs/student-portal.md` del backend ya está resuelto por BACK #183; esa documentación del backend está desactualizada.

## Rutas
- `/alumno/materiales` -> `VistaMaterialesAlumno`: tarjetas de los cursos del alumno con el número de archivos publicados.
- `/alumno/materiales/{sectionCourseId}` -> `VistaDetalleMateriales`: materiales del curso, con filtros y agrupados por mes. El segmento es el id del curso de la sección; si no es un entero positivo o no es de la matrícula del alumno se muestra «Curso no encontrado» sin pedir materiales.

## Capas
`vista -> hook -> adapter -> service (httpClient) -> tipos`.
- Vistas (`feature/alumno/vistas/materiales/`): `vistaMaterialesAlumno`, `vistaDetalleMateriales`, `component/cardCurso`. Van dentro de `StudentProfileGate`, así que sin matrícula (404 de `/v1/student/me`) no piden cursos ni materiales.
- Hooks (`src/hooks/useStudentMaterials.ts`): `useStudentMaterialCourses`, `useStudentCourseMaterials`, `useStudentMaterialDownload`. Usan `useStudentCard` (con su parámetro opcional `describeError`).
- Adapter (`src/adapters/studentMaterialsAdapter.ts`) y formato compartido (`src/lib/materialFormat.ts`, también usado por `ElementoMaterial`).
- Servicio (`src/services/student/studentMaterialsService.ts`) y contrato (`src/lib/classMaterialsContract.ts`, compartido con docente y gestión).
- Registro de rutas reales (`src/services/student/studentModules.ts`): todas las rutas coinciden exactas, salvo `/alumno/materiales`, que también cubre sus subrutas (`/alumno/materiales/301` es real; `/alumno/materiales-x` y `/alumno/horario/x` no). Una ruta sin registrar conserva el aviso de módulo simulado.

## Integración backend (R3)
| Elemento de la UI | Campo | Endpoint |
|---|---|---|
| Nombre del curso | `name` | `GET /v1/student/section-courses` |
| Docente | `teacherName` (`null` -> «Sin docente asignado») | `GET /v1/student/section-courses` |
| Contador de cursos | longitud de la lista de cursos | `GET /v1/student/section-courses` |
| N archivos (tarjeta) | longitud de la lista de materiales | `GET /v1/student/section-courses/{sectionCourseId}/materials` |
| Título | `title` | idem |
| Descripción | `description` (`null` -> se omite) | idem |
| Formato | `file.mimeType` (PDF, Word, PowerPoint) | idem |
| Tamaño | `file.sizeBytes` | idem |
| Archivo | `file.originalName` | idem |
| Autor | `authorTeacherName` | idem |
| Fecha | `publishedAt` (es-PE, America/Lima) | idem |
| Descarga | `url` (300 s) | `POST /v1/student/section-courses/{sectionCourseId}/materials/{materialId}/download-url` |
| Espacio usado, enlaces institucionales, semana, área | sin dato en el backend | eliminados |

- La lista llega completa (sin paginación ni filtros), publicada más reciente primero. Ninguna ruta lleva el id del alumno: el backend lo resuelve desde el JWT.
- Errores `{error, message, code}`; 401 y 403 sin `code`. `VALIDATION_ERROR` 400, `MATERIAL_CONTEXT_UNAVAILABLE` 404 (curso sin matrícula activa, material retirado o ajeno), `FILE_NOT_FOUND` 404, `FILE_STORAGE_UNAVAILABLE` 503, `MATERIAL_METHOD_NOT_ALLOWED` 405, `MATERIAL_INTERNAL_ERROR` 500. La interfaz traduce cada caso a un mensaje propio y nunca muestra el texto del servidor.

## Flujo de descarga
1. En el clic, de forma síncrona, `openPendingDownloadTab()` abre una pestaña en blanco (así el bloqueador de ventanas la permite) y corta su `opener`. Si el navegador la bloquea se muestra el aviso de ventanas emergentes y no se pide nada.
2. `deliverToPendingTab(tab, () => downloadUrl(sectionCourseId, materialId))` pide una URL firmada **nueva** y hace `location.replace(url)` en esa pestaña.
3. Mientras dura la petición, todos los botones de descarga quedan bloqueados y el pulsado muestra un indicador de carga.
4. La URL nunca se guarda en estado, DOM, caché ni registros; cada clic pide una nueva.
5. Si falla, se cierra la pestaña y se muestra el mensaje. Con 404 (`MATERIAL_CONTEXT_UNAVAILABLE` o `FILE_NOT_FOUND`) se recarga además la lista, porque ya no coincide con el servidor.

## Mocks
Rutas en `src/mocks/http/fixtures/alumno.ts` (rol ESTUDIANTE): la lista solo trae materiales PUBLICADOS de un curso de la sección del alumno; un curso ajeno responde 404 `MATERIAL_CONTEXT_UNAVAILABLE`; la descarga de un material retirado o ajeno responde lo mismo, y si no devuelve la URL de ejemplo con `expiresInSeconds: 300`. Con la semilla: curso 301 con 2 publicados (y 1 retirado que nunca se ve), 302 con 1 y 303 sin materiales.

## Decisiones técnicas
- **D1. Conteos por curso.** El backend no trae conteos: la lista de cursos muestra las tarjetas en cuanto llegan los cursos y pide un `list` por curso en paralelo; cada número aparece cuando llega su respuesta. Si un conteo falla, esa tarjeta no muestra insignia y las demás no se afectan. Los conteos se guardan por `sectionCourseId` mientras la vista siga montada: no se repiten al re-renderizar; solo «Reintentar» de los cursos los recarga.
- **D2. Sin columna lateral.** Se eliminan «Biblioteca y Almacenamiento» y «Enlaces Institucionales» (datos fijos sin endpoint): la cuadrícula de cursos ocupa todo el ancho.
- **D3. Agrupación por mes de publicación.** Los materiales no tienen semana ni área; se agrupan por el mes de `publishedAt` en hora de Lima, con el estilo del encabezado de grupo anterior. El mes lo escribe `Intl` en es-PE («Setiembre de 2026»).
- **Filtros en el cliente (sin número D).** El endpoint no admite parámetros: formato (Todos, PDF, Word, PowerPoint) y búsqueda por título (sin distinguir mayúsculas ni tildes) se aplican sobre la lista ya cargada, con vacío propio y «Limpiar filtros».
- **D4. Filtro defensivo de RETIRADO.** El servicio descarta cualquier material `RETIRADO` aunque el backend ya filtre (`publishedOnly`): defensa ante una regresión.

## Pendientes
- [ ] Si el backend añade conteos o paginación, reemplazar el `list` por curso de D1.
