# Siesta para LG

[English](README.md)

Cliente no oficial de [Jellyfin](https://jellyfin.org) para televisores LG con webOS. Es la versión web de [Siesta para Google TV](../README.es.md): mismo diseño, mismas pantallas y mismo comportamiento. Está hecha en JavaScript, sin framework, y pesa unos 250 KB. La interfaz está en español si la tele está en español y, si no, en inglés.

> **Experimental.** Se probó en un solo televisor LG, con webOS 26. Más abajo está [lo que funciona ahí y lo que falta probar](#pruebas-en-una-tele-real).

![Inicio](docs/inicio.jpg)

| | | |
|---|---|---|
| ![Películas](docs/peliculas.jpg) | ![Ficha de una película](docs/pelicula.jpg) | ![Reproductor](docs/reproductor.jpg) |

## Requisitos

- Un televisor LG con **webOS TV 6 o posterior** (modelos 2021 en adelante).
- Un servidor Jellyfin. Se prueba con Jellyfin 12.4.
- Una computadora en la misma red, solo para instalarla.

## Instalar

Siesta no está en la tienda de LG: se instala con el modo desarrollador, que es gratis.

**En la tele**

1. Instalá **Developer Mode** desde la tienda de apps y entrá con una cuenta de [LG Developer](https://webostv.developer.lge.com).
2. Activá *Dev Mode Status*. La tele se reinicia.
3. Volvé a abrir Developer Mode y activá *Key Server*. Dejá a la vista la IP y la passphrase.

**En la computadora**

1. Instalá [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases/latest), para Windows, macOS o Linux.
2. Agregá la tele con la IP y la passphrase.
3. En *Apps*, elegí instalar un archivo y seleccioná `siesta-lg.ipk`, del [último release](https://github.com/frandevaux/siesta/releases/latest).
4. Abrí Siesta en la tele y elegí tu servidor, o escribí su dirección. Para entrar, ingresá el código en Jellyfin, en Usuario → Quick Connect, o elegí *Usar contraseña*. Siesta no guarda la contraseña.

La sesión de Developer Mode **vence**. Si no la renovás desde esa app, la tele borra lo que se instaló así.

**Si la tele está rooteada**, Dev Manager la maneja igual, sin sesión que venza. Homebrew Channel instala apps desde repositorios y Siesta todavía no está en ninguno.

## Diferencias con Google TV

- El video lo decodifica la tele: TrueHD, FLAC y, donde LG no lo soporta, DTS los convierte el servidor.
- Los subtítulos ASS se ven como texto simple, sin efectos. Los PGS y los de DVD los incrusta el servidor, que para eso recodifica el video: quedan en la imagen y no se corren al abrir los controles.
- El temporizador frena el video y sale del reproductor, pero no apaga la tele: LG no publica ninguna API para eso.
- No hay fila de Siesta en el inicio de la tele: LG no ofrece una forma pública de agregarla.
- No está el ajuste de la frecuencia de la pantalla.
- Al cambiar la velocidad, la tele retrocede unos segundos.
- Está pensada para usarse también con el puntero y la rueda del Magic Remote, todavía sin probar en una tele.

## Pruebas en una tele real

**Probado en una LG con webOS 26**: reproducción directa, incluidos HDR y AV1, adelantar y retroceder, subtítulos de texto y ASS, su sincronización y el cambio de audio.

**Falta probar**:

- Otros modelos y versiones de webOS, desde webOS 6.
- Dolby Vision.
- Más variedad de videos convertidos por el servidor.
- La baja de volumen del temporizador, OK mantenido con el control y el puntero del Magic Remote.

Si la probás, contá cómo te fue en [Issues](https://github.com/frandevaux/siesta/issues), con el modelo y la versión de webOS.

## Compilar

Hace falta Node.js 20 o posterior. Desde esta carpeta:

```bash
npm install
npm run package    # deja dist/siesta-lg.ipk
```

Para instalarla y depurarla por consola, con la tele en modo desarrollador:

```bash
npx ares-setup-device            # nombre "lg", IP de la tele, puerto 9922, usuario prisoner
npx ares-novacom --getkey -d lg  # pide la passphrase
npm run install:tv -- -d lg
npm run launch -- -d lg
npm run debug -- -d lg           # inspector de Chrome conectado a la tele
```

### Pruebas

Las `e2e` usan el Chrome instalado en la computadora.

| Comando | Qué prueba |
|---|---|
| `npm test` | Funciones puras y que las traducciones estén completas |
| `npm run e2e:nav` | Ingreso y navegación, contra la [demo pública de Jellyfin](https://demo.jellyfin.org) |
| `npm run e2e:player` | Reproductor, contra un servidor simulado (necesita ffmpeg) |
| `npm run e2e:seasons` | Temporadas sueltas de Novedades y salto entre temporadas |
| `npm run e2e:home` | Ingreso con contraseña, carrusel de Inicio, botones y tarjetas (necesita ffmpeg) |
| `npm run e2e:videos` | Pestaña de recitales y otros videos |
| `npm run e2e:languages` | Idioma de los subtítulos y pistas elegidas a mano (necesita ffmpeg) |
| `npm run e2e:subtitles` | Que nada tape los subtítulos (necesita ffmpeg) |
| `npm run e2e:ambient` | Mezclas, temporizador y sincronización de subtítulos (necesita ffmpeg) |
| `npm run e2e:english` | La interfaz en inglés |
| `npm run screenshots` | Rehace las capturas de esta página con la demo |

## Licencia

GPL-3.0 o posterior; ver [LICENSE](../LICENSE). El código reutilizado está detallado en [NOTICE](NOTICE). Las capturas son de la demo pública de Jellyfin; Caminandes es de la Blender Foundation (CC BY). Siesta no está afiliada al proyecto Jellyfin ni a LG.
