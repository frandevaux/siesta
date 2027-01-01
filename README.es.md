<p align="center"><img src="docs/siesta.png" width="420" alt="Siesta"></p>

<p align="center">Cliente de <a href="https://jellyfin.org">Jellyfin</a> para Google TV, Android TV y LG webOS, liviano.</p>

<p align="center">
<a href="https://github.com/frandevaux/siesta/releases/latest"><b>Descargar</b></a> ·
<a href="#instalar">Instalar</a> ·
<a href="#compilar">Compilar</a> ·
<a href="README.md">English</a>
</p>

![Inicio, con una película destacada y la fila Seguir viendo](docs/inicio.jpg)

Siesta es una app **no oficial**, hecha en Kotlin con vistas nativas y pensada para equipos con poca memoria, como el Chromecast con Google TV. El APK pesa entre 6 y 7 MB. La interfaz sigue el idioma de la tele: español si está en español y, si no, inglés.

También hay versiones para otras teles, todas **experimentales**:

| Versión | Estado |
|---|---|
| [LG](lg/README.es.md), webOS 6 o posterior | Lista para descargar. Las versiones anteriores se probaron en una sola tele LG, con webOS 26; la 0.8.0, solo en un navegador. |
| [Samsung](tizen/README.es.md), modelos 2020 o posteriores | Nunca se probó en una tele real, solo en un navegador que la simula. Hay que compilarla y firmarla con un certificado de Samsung propio. |
| [Roku](roku/README.es.md) | Nunca se probó en un Roku real, solo en un simulador que no reproduce video. Hay que compilarla. |

Si tenés una Samsung o un Roku y querés probarla, [contanos cómo te fue](https://github.com/frandevaux/siesta/issues).

| | |
|---|---|
| ![Películas](docs/peliculas.jpg) | ![Ficha de una película](docs/pelicula.jpg) |
| ![Ficha de una serie con el botón Mezclar](docs/serie.jpg) | ![Reproductor con los controles abiertos](docs/reproductor.jpg) |

![Fila de Siesta en la pantalla principal de Google TV](docs/google-tv.jpg)

## Qué hace

Esto es lo que hace en Google TV y Android TV. Las otras versiones tienen algunas diferencias, detalladas en sus páginas: [LG](lg/README.es.md#diferencias-con-google-tv), [Samsung](tizen/README.es.md) y [Roku](roku/README.es.md).

- **Inicio** con lo que estás viendo, novedades, favoritos y colecciones, y un carrusel que propone títulos distintos cada vez que abrís la app, con el puntaje de la crítica si tu servidor lo tiene. Hay pestañas de películas, series, colecciones y búsqueda, con filtros por género y por lo que falta ver, y orden por Rotten Tomatoes o por puntuación de la gente, entre otros.
- **Siempre al día**: lo que agregás al servidor aparece en menos de un minuto, sin reiniciar la app. También se puede actualizar desde Ajustes.
- **Recitales y otros videos**: una biblioteca de videos caseros o musicales tiene su propia pestaña, con el nombre que lleva en tu servidor y un botón para mezclarla entera. Si hay varias, comparten la pestaña *Videos*.
- **Fila en Google TV** con lo que dejaste empezado y lo agregado recientemente, sin abrir la app.
- **Mezclar**: pone una serie, una colección o una biblioteca de videos al azar y sin fin, para dejar de fondo. No usa subtítulos y no cambia lo visto ni el avance.
- **Temporizador**: frena al terminar el video o a los 30, 60 o 90 minutos. Si le das permiso, también apaga la tele.
- **Reproducción directa** siempre que se pueda. Si falla, le pide al servidor que reempaquete el archivo y, como último recurso, que lo recodifique; el menú de calidad dice cuál de las tres estás viendo. En directo, los subtítulos de texto, ASS y PGS los dibuja la app: activarlos no obliga a recodificar.
- **En el reproductor**: subtítulos con idioma por defecto (distingue español latino y de España), tamaño y sincronización ajustables, elección de audio, capítulos, miniaturas al adelantar, salto de intros, velocidad, calidad y ajuste de la frecuencia de la pantalla.

## Instalar

Necesitás una tele o un dongle con Android 8 o posterior (o una LG con webOS 6) y un servidor Jellyfin. Se entra con Quick Connect o con usuario y contraseña. Siesta se prueba con Jellyfin 12.4 en un Chromecast con Google TV, incluidos Dolby Vision y subtítulos PGS.

| Archivo | Para qué equipo |
|---|---|
| [`siesta-arm32.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm32.apk) | Chromecast con Google TV y la mayoría de las teles. Si dudás, empezá por este. |
| [`siesta-arm64.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm64.apk) | Equipos con Android de 64 bits. Todavía no se probó en uno real. |
| [`siesta-lg.ipk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-lg.ipk) | Teles LG con webOS 6 o posterior. Experimental; se instala con [estos pasos](lg/README.es.md#instalar). |

**Desde la tele**, con la app [Downloader](https://play.google.com/store/apps/details?id=com.esaba.downloader):

1. Instalá Downloader desde Google Play y permitile instalar apps de origen desconocido.
2. Abrí `github.com/frandevaux/siesta/releases/latest` y elegí el APK.
3. Abrí Siesta, elegí tu servidor (la app lo busca en tu red) o escribí su dirección, e ingresá el código en Jellyfin, en Usuario → Quick Connect. Si preferís, elegí "Usar contraseña".

**Desde una computadora**, con la depuración activada en la tele:

```bash
adb connect IP_DE_LA_TELE:PUERTO
adb install -r siesta-arm32.apk
```

Las versiones nuevas se instalan encima, sin perder la sesión. Desde la 0.9.0, en Google TV y Android TV se puede actualizar desde **Ajustes → Buscar actualizaciones**: la app baja la versión nueva de GitHub y Android te pide confirmar. La primera vez hay que permitirle a Siesta instalar apps.

## Permisos y privacidad

La app solo se conecta a tu servidor. Mientras elegís uno, busca servidores Jellyfin en la red de tu casa, y se conecta con GitHub solo cuando buscás actualizaciones. No tiene anuncios ni estadísticas de uso.

| Permiso | Para qué |
|---|---|
| Red | Hablar con tu servidor. |
| Guía de TV | Publicar la fila en la pantalla principal. |
| Instalar apps (opcional) | Actualizar desde Ajustes. Android pide confirmar cada vez. |
| Administrador del dispositivo (opcional) | Que el temporizador apague la pantalla. Se activa y se quita desde Ajustes. Hay que quitarlo antes de desinstalar la app. |

Acepta servidores sin HTTPS porque es lo habitual en una red local. Sin HTTPS, la contraseña viaja sin cifrar: si entrás desde afuera de tu casa, usá HTTPS. La app no guarda la contraseña, solo la sesión.

## Compilar

Hacen falta JDK 21 y el SDK de Android (API 35).

```bash
./gradlew :app:testReleaseUnitTest :app:assembleRelease
```

Los APK quedan en `app/build/outputs/apk/release/`. Las otras versiones se compilan aparte, desde [`lg/`](lg/README.es.md#compilar), [`tizen/`](tizen/README.es.md) y [`roku/`](roku/README.es.md).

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

## Traducir

Las traducciones y correcciones son bienvenidas, como pull request o en [Issues](https://github.com/frandevaux/siesta/issues).

- **Google TV y Android TV**: copiá `app/src/main/res/values/strings.xml` a `values-xx/strings.xml`, donde `xx` es el código del idioma, traducilo y sumá el idioma a `app/src/main/res/xml/locales.xml`.
- **LG y Samsung**: copiá `lg/src/texts/en.js` a `xx.js`, traducilo y sumalo a `LANGUAGES` en `lg/src/texts.js`. Samsung tiene unos pocos textos propios en `tizen/src/texts`.
- **Roku**: copiá `roku/app/lib/texts/en.bs`, traducilo y sumalo a `roku/app/lib/texts.bs`.

Las pruebas verifican que no falte ningún texto ni dato.

## Licencia

GPL-3.0 o posterior; ver [LICENSE](LICENSE). Siesta reutiliza código de [DUNE](https://github.com/Sam42a/DUNE) y [Jellyfin for Android TV](https://github.com/jellyfin/jellyfin-androidtv); el detalle y los componentes de terceros están en [NOTICE](NOTICE), [lg/NOTICE](lg/NOTICE), [tizen/NOTICE](tizen/NOTICE) y [roku/NOTICE](roku/NOTICE).

Las capturas son de la [demo pública de Jellyfin](https://demo.jellyfin.org). Caminandes es de la Blender Foundation (CC BY). Siesta no está afiliada al proyecto Jellyfin, ni a LG, Samsung o Roku.
