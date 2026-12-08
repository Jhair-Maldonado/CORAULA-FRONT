/**
 * Catálogo local de las versiones de la política de uso del personal (FRONT #200, RFC-027).
 *
 * El backend no expone el texto: el login informa la versión vigente (`usagePolicyVersion`) y aquí se busca su documento.
 * DECISION(#200): el texto vive en el frontend, versionado por la clave del catálogo, porque el backend solo registra la
 * versión aceptada. Publicar una versión nueva exige añadir su entrada aquí antes de que el backend la declare vigente;
 * una versión sin entrada bloquea la pantalla (sin POST) y deja solo «Cerrar sesión».
 */

/** Párrafo de texto corrido. */
export interface PoliticaParrafo {
  tipo: 'parrafo';
  texto: string;
}

/** Lista de viñetas. */
export interface PoliticaLista {
  tipo: 'lista';
  items: readonly string[];
}

export type PoliticaBloque = PoliticaParrafo | PoliticaLista;

export interface PoliticaSeccion {
  titulo: string;
  bloques: readonly PoliticaBloque[];
}

export interface PoliticaDocumento {
  titulo: string;
  /** Línea oficial de versión y vigencia, tal cual la publica la institución; no se reconstruye desde la fecha. */
  subtitulo: string;
  secciones: readonly PoliticaSeccion[];
}

/** Documentos por versión (por ejemplo «v1»). */
export type CatalogoPolitica = Readonly<Record<string, PoliticaDocumento>>;

/**
 * Catálogo de producción. El texto de v1 es el oficial entregado por la institución: no se edita sin una versión nueva.
 */
export const POLITICA_USO: CatalogoPolitica = {
  v1: {
    titulo: 'Política de uso aceptable del sistema CORAULA — Personal de la I.E.P. Sagrado Corazón',
    subtitulo: 'Versión v1 · Vigente desde el 08/12/2026',
    secciones: [
      {
        titulo: '1. Alcance',
        bloques: [
          { tipo: 'parrafo', texto: 'Esta política se aplica a todo el personal con cuenta en CORAULA: Dirección, Secretaría y docentes. Al aceptarla, te comprometes a usar el sistema solo para fines institucionales.' },
        ],
      },
      {
        titulo: '2. Cuenta personal e intransferible',
        bloques: [
          { tipo: 'parrafo', texto: 'Tu cuenta es solo tuya. No compartas tu contraseña ni permitas que otra persona use tu sesión. Al primer ingreso debes cambiar la contraseña temporal. El personal tiene una sola sesión activa a la vez: si inicias sesión en otro equipo, la anterior se cierra.' },
        ],
      },
      {
        titulo: '3. Protección de datos personales',
        bloques: [
          { tipo: 'parrafo', texto: 'CORAULA contiene datos de estudiantes menores de edad y de sus familias, protegidos por la Ley N.º 29733, Ley de Protección de Datos Personales, y su reglamento. Solo debes consultar la información que necesitas para tus funciones. Está prohibido copiar, fotografiar, descargar o difundir datos de estudiantes, apoderados o personal fuera de los fines institucionales.' },
        ],
      },
      {
        titulo: '4. Registro y auditoría',
        bloques: [
          { tipo: 'parrafo', texto: 'El sistema registra los inicios de sesión, los cambios de notas y asistencia, las correcciones con su motivo, las acciones administrativas y las lecturas supervisadas. Estos registros pueden revisarse ante incidencias o denuncias.' },
        ],
      },
      {
        titulo: '5. Mensajería supervisada',
        bloques: [
          { tipo: 'parrafo', texto: 'La mensajería es un canal institucional:' },
          {
            tipo: 'lista',
            items: [
              'Se usa de lunes a viernes, de 8:00 a 18:00, sin archivos adjuntos.',
              'Los mensajes se conservan 15 días, salvo los que estén reportados.',
              'El sistema bloquea términos inapropiados.',
              'La Dirección puede leer una conversación solo con un motivo, y esa lectura queda registrada.',
              'Mantén un trato respetuoso y reporta cualquier mensaje inadecuado.',
            ],
          },
        ],
      },
      {
        titulo: '6. Integridad académica',
        bloques: [
          { tipo: 'parrafo', texto: 'Registra la asistencia y las notas con veracidad y dentro de los plazos. Toda corrección exige un motivo y queda registrada.' },
        ],
      },
      {
        titulo: '7. Seguridad',
        bloques: [
          { tipo: 'parrafo', texto: 'Cierra sesión al terminar, en especial en equipos compartidos. Si notas un acceso no autorizado, una alerta de seguridad o un error que exponga datos, repórtalo de inmediato a la Dirección o a Coordinación técnica.' },
        ],
      },
      {
        titulo: '8. Incumplimiento',
        bloques: [
          { tipo: 'parrafo', texto: 'Si se incumple esta política, la cuenta puede suspenderse y se aplican las medidas que establezca el Reglamento Interno de la institución, sin perjuicio de las responsabilidades legales que correspondan.' },
        ],
      },
      {
        titulo: '9. Cambios',
        bloques: [
          { tipo: 'parrafo', texto: 'La institución puede actualizar esta política. Cuando cambie la versión, deberás aceptarla otra vez para seguir usando el sistema.' },
        ],
      },
    ],
  },
};
