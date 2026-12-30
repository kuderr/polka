export default {
  title: 'Polka en tu propio servidor',
  lead: 'Si usas un solo equipo, te basta con la aplicación de escritorio. Para abrir la misma biblioteca desde varios dispositivos, ejecuta Polka en tu propio servidor Linux.',
  labels: {
    install: 'Instalar e iniciar',
    check: 'Comprobar el estado',
    stop: 'Detener',
    start: 'Iniciar',
    linger: 'Mantener activo al cerrar sesión',
    remove: 'Eliminar el servicio',
    tunnel: 'Abrir un túnel SSH',
    address: 'Dirección en tu equipo',
    key: 'Ruta al archivo de la clave',
    copy: 'Copiar',
    copied: 'Copiado',
    retry: 'Seleccionado · Ctrl/Cmd+C',
  },
  sections: {
    server: [
      'Instala Polka en Linux',
      'Necesitas Linux x64 con glibc 2.36 o posterior, systemd --user, curl, unzip y sha256sum.',
      [
        'Inicia sesión en el servidor con la cuenta de usuario que será propietaria de la biblioteca. Ejecuta el comando de instalación sin sudo.',
        'El instalador descarga el servidor, verifica la suma de comprobación SHA-256 e inicia Polka en segundo plano. Te mostrará la ruta al archivo de la clave.',
        'Por defecto, la biblioteca se guarda en ~/.local/share/Polka/Library. Solo un proceso de Polka puede abrir esa carpeta a la vez. Puedes conectar varios dispositivos a ese proceso.',
      ],
    ],
    service: [
      'Gestiona el servicio',
      'Polka se inicia cuando entras en Linux. Ejecuta estos comandos en el servidor con la misma cuenta de usuario.',
      [
        'Comprueba el estado del servicio con systemctl --user. El estado active (running) indica que el servidor está en marcha.',
        'Para desactivar el servidor temporalmente, detén el servicio. Cuando vuelvas a necesitarlo, ejecuta el comando de inicio.',
        'Si quieres que Polka siga en marcha al cerrar la sesión SSH y arranque tras un reinicio antes de que inicies sesión, usa loginctl enable-linger. Este ajuste afecta a todos los servicios de tu cuenta de usuario.',
        'Al eliminar el servicio, se desactiva el inicio automático. El programa y la biblioteca se quedan en el disco.',
      ],
    ],
    remote: [
      'Abre un túnel SSH',
      'Si ya accedes al servidor por SSH, puedes usar esa conexión para acceder a Polka. Mantén el puerto del servidor cerrado a Internet.',
      [
        'Sustituye user@host por tu nombre de usuario y la dirección del servidor Linux, con el signo @ entre ambos. Ejecuta el comando en el equipo desde el que vas a trabajar.',
        'Mientras el túnel esté activo, el puerto 37842 de tu equipo se conectará al puerto 37841 del servidor. Para entrar, usa la dirección local de esta sección.',
        'Si ya tienes un proxy inverso privado con HTTPS en el servidor, puedes dirigirlo al puerto 37841 de la dirección 127.0.0.1. En ese caso, usa la dirección del proxy.',
      ],
    ],
    login: [
      'Entra en tu biblioteca',
      'Todos los dispositivos usan la misma clave. Cualquier persona que pueda conectarse al servidor y tenga la clave podrá leer, modificar y eliminar todos tus materiales. No hay cuentas ni contraseñas individuales.',
      [
        'En el servidor, abre access.key en la ruta que te mostró el instalador y copia todo su contenido. Mantén la clave en privado. La extensión tiene su propia clave, capture.key, que solo permite añadir materiales.',
        'En el navegador, abre la dirección del túnel, pega la clave en «Clave de acceso» y pulsa «Entrar». El navegador guarda la clave en tu perfil. En un equipo compartido, elige «Ajustes → Salir» y cierra todas las pestañas de Polka.',
        'En la aplicación de escritorio, elige «Ajustes → Biblioteca → Conectar a otra biblioteca». Introduce la misma dirección y la misma clave. Pulsa «Conectar». Tu biblioteca local seguirá en este equipo.',
      ],
    ],
    revoke: [
      'Cambia la clave',
      'Cuando cambias la clave compartida, la anterior deja de funcionar en todos los dispositivos.',
      [
        'Guarda los cambios y detén el servicio de Polka en el servidor.',
        'Mueve access.key a una carpeta privada fuera de la biblioteca. Si alguien más pudo ver la clave, mueve también capture.key. Deja polka.sqlite y la carpeta files en su sitio.',
        'Inicia el servicio. Polka creará claves nuevas para sustituir los archivos que has movido. Tus tarjetas y archivos adjuntos se conservarán.',
        'Vuelve a entrar en los navegadores y actualiza la conexión en las aplicaciones de escritorio. Si cambiaste capture.key, copia los nuevos datos de conexión para la extensión.',
      ],
    ],
    trouble: [
      'Si no puedes conectarte',
      'Comprueba el servicio, el túnel y la clave, en ese orden.',
      [
        'Si systemctl --user no está disponible, entra directamente en el servidor con la cuenta que usaste para instalar Polka. Comprueba que systemd esté en marcha para ese usuario.',
        'Si el servicio no se inicia, comprueba si el puerto 37841 está ocupado o si otro proceso de Polka ya tiene abierta la carpeta de la biblioteca.',
        'Si la página no se abre, revisa la conexión SSH y el puerto 37842 de tu equipo. Si se corta la conexión, vuelve a abrir el túnel.',
        'Si el servidor rechaza la clave, copia el contenido del archivo access.key actual del servidor. La ruta del archivo y la clave de la extensión no sirven para entrar.',
      ],
    ],
  },
}
