<p align="center"><img src="docs/siesta.png" width="420" alt="Siesta"></p>

<p align="center">Cliente de <a href="https://jellyfin.org">Jellyfin</a> para Google TV, Android TV y LG webOS, liviano.</p>

<p align="center">
<a href="https://github.com/frandevaux/siesta/releases/latest"><b>Descargar</b></a> ·
<a href="#instalar">Instalar</a> ·
<a href="#compilar">Compilar</a> ·
<a href="#english">English</a>
</p>

![Inicio, con una película destacada y la fila Seguir viendo](docs/inicio.jpg)

Siesta es una app **no oficial**, hecha en Kotlin con vistas nativas y pensada para equipos con poca memoria, como el Chromecast con Google TV. El APK pesa entre 6 y 7 MB. Por ahora la interfaz está solo en español.

También hay una [versión para teles LG](lg/README.md), **experimental**: la 0.4.0 se usó en una tele real; la 0.6.0 se probó solo en Chrome de escritorio.

| | |
|---|---|
| ![Películas](docs/peliculas.jpg) | ![Ficha de una película](docs/pelicula.jpg) |
| ![Ficha de una serie con el botón Mezclar](docs/serie.jpg) | ![Reproductor con subtítulos y controles](docs/reproductor.jpg) |

![Fila de Siesta en la pantalla principal de Google TV](docs/google-tv.jpg)

## Qué hace

Esto es lo que hace en Google TV y Android TV. La versión LG tiene [algunas diferencias](lg/README.md#diferencias-con-google-tv).

- **Inicio** con lo que estás viendo, novedades, favoritos y colecciones, y un carrusel que propone títulos distintos cada vez que abrís la app, con el puntaje de la crítica si tu servidor lo tiene. Hay pestañas de películas, series, colecciones y búsqueda, con filtros por género y por lo que falta ver.
- **Fila en Google TV** con lo que dejaste empezado y lo agregado recientemente, sin abrir la app.
- **Mezclar**: pone una serie o una colección al azar y sin fin, para dejar de fondo. No usa subtítulos y no cambia lo visto ni el avance.
- **Temporizador**: frena al terminar el video o a los 30, 60 o 90 minutos. Si le das permiso, también apaga la tele.
- **Reproducción directa** siempre que se pueda. Si falla, le pide al servidor que reempaquete el archivo y, como último recurso, que lo recodifique.
- **En el reproductor**: subtítulos con idioma por defecto (distingue español latino y de España), tamaño y sincronización ajustables, elección de audio, capítulos, miniaturas al adelantar, salto de intros, velocidad, calidad y ajuste de la frecuencia de la pantalla.

## Instalar

Necesitás una tele o un dongle con Android 8 o posterior (o una LG con webOS 6) y un servidor Jellyfin. Se entra con Quick Connect o con usuario y contraseña. Siesta se prueba con Jellyfin 12.4.

| Archivo | Para qué equipo |
|---|---|
| [`siesta-arm32.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm32.apk) | Chromecast con Google TV y la mayoría de las teles. Si dudás, empezá por este. |
| [`siesta-arm64.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm64.apk) | Equipos con Android de 64 bits. Todavía no se probó en uno real. |
| [`siesta-lg.ipk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-lg.ipk) | Teles LG con webOS 6 o posterior. Experimental; se instala con [estos pasos](lg/README.md#instalar). |

**Desde la tele**, con la app [Downloader](https://play.google.com/store/apps/details?id=com.esaba.downloader):

1. Instalá Downloader desde Google Play y permitile instalar apps de origen desconocido.
2. Abrí `github.com/frandevaux/siesta/releases/latest` y elegí el APK.
3. Abrí Siesta, escribí la dirección de tu servidor e ingresá el código en Jellyfin, en Usuario → Quick Connect. Si preferís, elegí "Usar contraseña".

**Desde una computadora**, con la depuración activada en la tele:

```bash
adb connect IP_DE_LA_TELE:PUERTO
adb install -r siesta-arm32.apk
```

Las versiones nuevas se instalan encima, sin perder la sesión. Siesta no se actualiza sola.

## Permisos y privacidad

La app solo se conecta a tu servidor: no tiene anuncios ni estadísticas de uso.

| Permiso | Para qué |
|---|---|
| Red | Hablar con tu servidor. |
| Guía de TV | Publicar la fila en la pantalla principal. |
| Administrador del dispositivo (opcional) | Que el temporizador apague la pantalla. Se activa y se quita desde Ajustes. Hay que quitarlo antes de desinstalar la app. |

Acepta servidores sin HTTPS porque es lo habitual en una red local. Sin HTTPS, la contraseña viaja sin cifrar: si entrás desde afuera de tu casa, usá HTTPS. La app no guarda la contraseña, solo la sesión.

## Compilar

Hacen falta JDK 21 y el SDK de Android (API 35).

```bash
./gradlew :app:testReleaseUnitTest :app:assembleRelease
```

Los APK quedan en `app/build/outputs/apk/release/`. La versión LG se compila aparte, desde [`lg/`](lg/README.md#compilar).

<details>
<summary>Firmar con una clave propia</summary>

Sin configuración, el APK se firma con la clave de debug de la máquina. Para usar otra, creala y guardá una copia, porque sin ella no se pueden publicar actualizaciones:

```bash
keytool -genkeypair -v -keystore siesta.jks -alias siesta -keyalg RSA -keysize 4096 -validity 10000
```

Después creá `keystore.properties` en la raíz. Git ignora los dos archivos.

```properties
storeFile=siesta.jks
storePassword=...
keyAlias=siesta
keyPassword=...
```

</details>

## English

Siesta is an **unofficial**, lightweight, native Jellyfin client for Google TV and Android TV. The interface is in Spanish only for now.

- Direct play first, with remux and transcode as fallbacks.
- A Google TV home row with what you are watching and what was recently added.
- Endless shuffle for a series or collection, without touching your watch history.
- Sleep timer that can also turn the screen off.

An **experimental** [LG webOS version](lg/README.md) is also available. Version 0.4.0 ran on a real TV; 0.6.0 has only been tested in desktop Chrome.

To install it on Android, download [`siesta-arm32.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm32.apk) (Chromecast with Google TV and most TVs) or [`siesta-arm64.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm64.apk), then sideload it with Downloader or `adb install`. It needs Android 8 or later. Sign in with Quick Connect or with your username and password.

## Licencia

GPL-3.0 o posterior; ver [LICENSE](LICENSE). Siesta reutiliza código de [DUNE](https://github.com/Sam42a/DUNE) y [Jellyfin for Android TV](https://github.com/jellyfin/jellyfin-androidtv); el detalle y los componentes de terceros están en [NOTICE](NOTICE) y [lg/NOTICE](lg/NOTICE).

Las capturas son de la [demo pública de Jellyfin](https://demo.jellyfin.org). Caminandes es de la Blender Foundation (CC BY). Siesta no está afiliada al proyecto Jellyfin ni a LG.
