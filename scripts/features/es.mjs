export default {
  title: 'Qué puedes hacer con Polka',
  lead: 'Este proyecto sobre iluminación en Unreal Engine reúne lecciones, capturas y notas. Mira cómo organizar los materiales y preparar un plan de estudio.',
  subjects: {
    capture: [
      'Enlaces sin duplicados',
      'Uno de los cuatro enlaces está repetido. Las tres tarjetas nuevas usan portadas del proyecto de ejemplo de Polka.',
      [
        'Pulsa «Añadir» y pega los enlaces en líneas separadas o con un espacio entre ellos.',
        'Con Polka en marcha, pulsa Ctrl+Shift+Space desde cualquier aplicación para abrir «Captura rápida».',
        'Con la extensión de Chrome o Edge, pulsa Alt+Shift+L en YouTube para guardar un enlace al segundo actual del vídeo.',
      ],
    ],
    shelf: [
      'Tarjetas y notas en el estante',
      'Mueve tres tarjetas a «Referencias» y añade una nota para comparar dos tipos de iluminación.',
      [
        'Mantén pulsada la tecla Ctrl, selecciona las tarjetas y arrástralas a una carpeta de la barra lateral.',
        'En la carpeta, pulsa «Añadir», anota las tareas y abre la tarjeta guardada en el estante.',
        'Ctrl+K busca en toda la biblioteca y puedes cambiar el atajo en «Ajustes».',
      ],
    ],
    gallery: [
      'Galería sin recortes',
      'Las cinco imágenes se amplían y tanto la panorámica como las fotos verticales siguen viéndose enteras.',
      [
        'Abre «Galería» y elige «Tarjetas grandes» en el menú de ordenación.',
        'Aplica el filtro «Imágenes» para ver solo las fotos e ilustraciones.',
        'En «Vista de carpeta», elige «Incluir material de subcarpetas» para comparar imágenes de distintas subcarpetas.',
      ],
    ],
    detail: [
      'Tareas y enlaces en una tarjeta',
      'Marca «Comparar las sombras» y abre «Niebla en un bosque de coníferas». Al volver, verás dos de las tres tareas completadas.',
      [
        'Pulsa el signo más junto a «Tareas» o «Enlaces» para añadir una tarea o pegar varios enlaces a la vez.',
        'Al marcar una tarea se actualiza la línea correspondiente en la nota de Markdown. Así solo tienes que mantener una lista.',
        'En el editor, pulsa «Organizar» y elige qué líneas convertir en tareas y qué enlaces mostrar por separado.',
      ],
    ],
    board: [
      'Conexiones en el tablero',
      'Mueve una nota adhesiva y conéctala con la de al lado. Las dos conexiones originales se conservan.',
      [
        'Selecciona las tarjetas en el estante y pulsa «Al tablero».',
        'Pulsa N para crear una nota adhesiva y arrastra el puntero desde un punto del borde hasta otro bloque.',
        'Polka guarda el tablero automáticamente. Elige «Guardar como PNG» para compartir una imagen del tablero.',
      ],
    ],
    focus: [
      'Céntrate en una idea',
      'Con «Enfocar» solo quedan a la vista una nota adhesiva y las dos tarjetas conectadas a ella.',
      [
        'Selecciona la nota y pulsa «Enfocar». En «Elementos conectados directamente», elige «Ocultar el resto».',
        'Elige «Todos los elementos conectados» para seguir cada rama más allá de la primera conexión.',
        'Pulsa Esc para volver a la vista anterior. Los bloques siguen en su sitio.',
      ],
    ],
    study: [
      'Plan de estudio para hoy',
      'Pulsa «Estudiado» en «Iluminación con Lumen». Se abre «Niebla en un bosque de coníferas» y quedan dos pasos en el plan.',
      [
        'Arrastra las tarjetas a «Para hoy» y ordena los pasos a tu gusto.',
        'Cuando vuelvas a la lista, Polka abrirá el primer paso pendiente.',
        'En el tablero, activa «Mostrar progreso» y elige una lista de estudio para marcar sus pasos en las propias tarjetas.',
      ],
    ],
    storage: [
      'Archivos y copias de seguridad',
      'En «Ajustes» encontrarás la ruta de los archivos adjuntos y el botón «Guardar ZIP».',
      [
        'Por defecto, Polka guarda los archivos en tu equipo. Puedes abrir la carpeta desde «Biblioteca».',
        'Para una transferencia puntual, guarda el ZIP en «Copia de seguridad» y restáuralo en una biblioteca vacía.',
        'Para sincronizar, elige una carpeta en la nube y espera a que se transfieran los archivos antes de conectar el segundo equipo.',
      ],
    ],
    agents: [
      'Conecta un agente',
      'En «Ajustes», abre «Agentes · MCP», elige Claude Code y copia las instrucciones de conexión.',
      [
        'El cliente inicia Polka en tu equipo con --mcp y se comunica con la aplicación por stdio.',
        'Polka incluye la ruta del programa, así que no necesitas una URL HTTP ni la ruta de la base de datos.',
        'Envía las instrucciones a un agente de confianza, ya que puede compartir texto de tu biblioteca con el proveedor de su modelo.',
      ],
    ],
  },
  preview: {
    title: 'En desarrollo',
    notice: 'Estas funciones están en la versión de prueba. Aún no están incluidas en Polka {version}.',
    settings: 'Ajustes → Atajos de teclado → Desde cualquier aplicación → Ventana de referencia',
    explore: 'Ver las nuevas funciones',
    shortcuts: {
      reference: [
        'Referencia en primer plano',
        'Con Polka en marcha, muestra u oculta la ventana. Dentro de ella, pulsa Ctrl+K para elegir otro tablero o material. Si el atajo está ocupado, abre la ventana desde el menú de Polka y elige otro atajo en Ajustes.',
      ],
      tabs: [
        'Nueva pestaña en la aplicación de escritorio',
        'Elige una carpeta o un tablero. Ctrl+W cierra la pestaña y Ctrl+Shift+T la recupera. En el navegador, usa los botones de las pestañas de Polka.',
      ],
      images: [
        'Vista rápida de imágenes',
        'Enfoca una imagen en el estante o en el tablero y pulsa Q. Recorre las imágenes con las flechas. Enter abre la tarjeta y Esc te devuelve al punto de partida. En el estante, pulsa la barra espaciadora para seleccionar. En el tablero, mantenla pulsada y arrastra el lienzo.',
      ],
    },
    screens: {
      picker: 'Elegir un tablero o material',
      preview: 'Ver y seleccionar imágenes',
    },
    examples: {
      reference: [
        'El tablero siempre a la vista',
        'Ventana de referencia con tres imágenes, una nota de iluminación y el control de opacidad',
        [
          'Abre «Ventana de referencia» desde el menú de Polka o la bandeja del sistema. Elige un tablero o una tarjeta de la biblioteca y ajusta la opacidad. La ventana se mantiene por encima de las demás.',
          'Abre una carpeta y un tablero en pestañas contiguas. Al volver a la carpeta encontrarás la misma búsqueda y selección.',
        ],
      ],
      selection: [
        'De la búsqueda al tablero',
        'Dos pestañas y tres tarjetas seleccionadas para añadirlas al tablero',
        [
          'Busca en una carpeta, incluye las subcarpetas o busca en toda la biblioteca. Guarda una colección por carpeta, etiquetas, tipo y fecha. Los nuevos resultados aparecen automáticamente.',
          'Pulsa Q para comparar imágenes. Selecciona las que quieras en el estante y elige «Al tablero». Polka omite las tarjetas que ya están allí.',
          'El menú de la tarjeta deja «Para hoy» a mano y agrupa las opciones de copiar, exportar y compartir un archivo.',
        ],
      ],
      passage: [
        'Ir al fragmento exacto',
        'Coincidencias de Lumen en una nota sobre la profundidad de una escena',
        [
          'Abre una nota desde los resultados. En la barra de coincidencias, Enter lleva a la siguiente y Shift+Enter a la anterior. Esc te devuelve a los resultados.',
          'En macOS 13 o posterior puedes activar el reconocimiento local de texto en inglés y ruso para buscar en capturas PNG y JPEG.',
        ],
      ],
      reader: [
        'Retomar la lectura',
        'PDF con miniaturas a la izquierda y la página actual resaltada',
        [
          'Desplázate por todo el PDF o salta a una página con las miniaturas de la izquierda. Puedes ocultar ese panel para leer.',
          'Polka recuerda la posición y el zoom. Los archivos de audio y vídeo quedan en pausa en el momento guardado hasta que pulses reproducir.',
        ],
      ],
    },
  },
}
