<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-dark.svg">
    <img src="public/logo-light.svg" alt="ATV Vault" width="340">
  </picture>
</p>

Reproductor web de tu propia música. Lee las carpetas que elijas de tu dispositivo y de tu nube, y se instala como app en el teléfono o la computadora. No tiene servidor: la biblioteca, las sesiones y las descargas se quedan en tu navegador.

## Fuentes

| Fuente | Cómo funciona |
| --- | --- |
| Carpeta local en Chrome y Edge | Se lee en su sitio, sin copiar nada. El navegador puede volver a pedir permiso al abrir la app. |
| Carpeta local en Safari (iPhone, iPad, Mac) y Firefox | Estos navegadores no dejan recordar carpetas, así que se guarda una copia en la app. |
| Google Drive, Dropbox y OneDrive | Eliges las carpetas. Requiere un ID de cliente (ver abajo). |
| Navidrome y servidores Subsonic | Dirección, usuario y contraseña. El servidor debe usar `https` y permitir CORS. |

## Funciones

- Biblioteca por artistas, álbumes, canciones, favoritas y playlists, con búsqueda que ignora acentos.
- Etiquetas y portadas de MP3, M4A, FLAC, OGG, Opus y WAV. El formato que suena depende del navegador.
- Letras sincronizadas por línea, y por palabra cuando existen. Se toman del archivo, de un `.lrc` junto a la canción, de tu servidor Navidrome o de [LRCLIB](https://lrclib.net). La búsqueda en LRCLIB envía título, artista, álbum y duración, y se puede desactivar en Fuentes.
- Cola editable, mezcla, repetición y temporizador.
- Transición suave entre canciones, de 2 a 12 segundos. Las canciones seguidas de un mismo álbum se enlazan sin mezcla. No funciona en iPhone ni iPad, porque Safari no deja cambiar el volumen desde una web.
- Controles en la pantalla de bloqueo.
- Edición de etiquetas y portada por canción o por álbum, con datos de Deezer. Los cambios viven en la app y en el respaldo; los archivos originales no se modifican.
- Completado automático de portada, álbum, año, género y número de pista cuando faltan.
- Cuenta con Google para respaldar y combinar entre dispositivos playlists, favoritas, historial, fuentes e información de las canciones. También se puede guardar en un archivo.
- Canciones de la nube disponibles sin conexión.
- Tema claro y oscuro.

## Respaldo

El respaldo se guarda en la carpeta oculta que Google Drive reserva para la app (`appDataFolder`), dentro de la cuenta del usuario, con el permiso `drive.appdata`. No incluye audio, contraseñas ni sesiones. En otro dispositivo, las fuentes de nube aparecen listas para volver a conectar y las playlists recuperan sus canciones cuando la música está disponible.

La sesión de Google dura una hora. Los cambios hechos después se respaldan al volver a entrar.

## Deezer

La API pública de Deezer no admite CORS y solo responde a otras webs con JSONP, que ejecuta un script remoto. Por eso las consultas ocurren en `public/deezer.html`, dentro de un marco con `sandbox="allow-scripts"`: no comparte origen con la app y no puede leer la biblioteca ni las sesiones. Cada búsqueda envía título, artista y álbum. El uso de los datos queda sujeto a las condiciones de Deezer para desarrolladores.

## Desarrollo

Requiere Node 22 o posterior.

```bash
npm install
npm run dev
npm test
npm run build   # genera dist/
```

`dist/` es un sitio estático: sirve en cualquier alojamiento con `https`.

## Conectar las nubes

Cada nube pide registrar la app una vez. Copia el ID de cliente en `src/config.js`, o pégalo en la app al conectar (queda solo en ese navegador). Es un dato público. **Nunca subas un secreto de cliente.**

La URI de redirección es la dirección exacta de la app, con la barra final, por ejemplo `https://vault.atvapp.cc/`.

- **Google Drive:** en Google Cloud Console activa la API de Google Drive y crea un ID de cliente OAuth de tipo *Aplicación web*. El permiso `drive.readonly` es restringido: mientras la app esté en modo de prueba solo entran las cuentas que agregues como usuarios de prueba. La sesión dura una hora y después hay que volver a conectar; lo ya descargado sigue sonando.
- **Dropbox:** crea una app en Dropbox App Console con los permisos `files.metadata.read` y `files.content.read`.
- **OneDrive:** registra una aplicación en Microsoft Entra que admita cuentas personales, con la URI en la plataforma *Aplicación de página única (SPA)*.

## Publicación

Cada cambio en `main` ejecuta las pruebas y publica en GitHub Pages con `.github/workflows/deploy.yml`.

## Estructura

```
src/lib      almacenamiento, etiquetas, biblioteca y motor de audio
src/sources  carpetas locales, nubes, Subsonic e inicio de sesión
src/ui       pantallas y componentes
public       iconos, manifiesto y service worker
```
