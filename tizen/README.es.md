# Siesta para Samsung

[English](README.md)

Cliente no oficial de [Jellyfin](https://jellyfin.org) para televisores Samsung con Tizen. Es la [versión de Siesta para LG](../lg/README.es.md) con reproductor, control remoto y formatos propios de Samsung: mismo diseño, mismas pantallas y mismo comportamiento. La interfaz está en español si la tele está en español y, si no, en inglés.

> **Todavía no se probó en una tele real.** Solo corrió en Chrome, contra una Samsung simulada. Más abajo está [lo que falta probar](#qué-se-probó-y-qué-no).

![Inicio, en la versión de LG](../lg/docs/inicio.jpg)

## Requisitos

- Un televisor Samsung con **Tizen 5.5 o posterior** (modelos 2020 en adelante).
- Un servidor Jellyfin.
- Una computadora en la misma red y una cuenta gratuita de Samsung, solo para instalarla.

## Instalar

Siesta no está en la tienda de Samsung. Las Samsung solo aceptan apps firmadas con un certificado ligado a **tu** cuenta y a **tu** tele: por eso el `.wgt` viene sin firmar y lo firmás vos.

**En la tele**

1. Abrí *Apps*, entrá a *Configuración de Apps* y marcá `12345` con el control.
2. Activá *Developer mode*, escribí la IP de tu computadora y reiniciá la tele.
3. Anotá el identificador de la tele (DUID): *Configuración → Soporte técnico → Contactar con Samsung → ID exclusivo del dispositivo*. Los nombres pueden variar según el modelo.

**En la computadora**

1. Instalá [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html) con *TV Extension*, *Samsung Certificate Extension* y *Web CLI*.
2. En *Device Manager → Remote Device Manager*, agregá la tele con su IP y el puerto 26101, y conectala.
3. En *Certificate Manager*, creá un certificado **Samsung** para **TV**. Entrá con tu cuenta de Samsung y agregá el DUID de la tele. [Samsung explica cada paso](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html). Guardá una copia: para actualizar la app hace falta el mismo certificado.
4. Descomprimí `siesta-samsung.wgt` (es un zip común) en una carpeta `siesta`. Después firmala, instalala y abrila, con el nombre del perfil que elegiste y el nombre de la tele que muestra `sdb devices`:

```bash
tizen package -t wgt -s PERFIL -- siesta
tizen install -t NOMBRE_TELE --name Siesta.wgt -- siesta
tizen run -t NOMBRE_TELE -p SiestaJfin.Siesta
```

Samsung también tiene una [extensión para Visual Studio Code](https://developer.samsung.com/smarttv/develop/tools/additional-tools/vscode/creating-certificates.html) que crea el certificado y se conecta a la tele sin Tizen Studio.

Si la tele responde `App install fail`, casi siempre es el certificado: fijate que sea de Samsung, no de Tizen, y que incluya el DUID.

## Diferencias con LG

- El video lo reproduce AVPlay, el reproductor propio de Samsung, que es el que recomienda para 4K y para cambiar el audio. No tiene cámara lenta ni 1,25×, así que **no está el ajuste de velocidad**, y no puede agrandar la imagen, así que no está *Llenar recortando*.
- El temporizador frena el video sin bajar antes el volumen: AVPlay no tiene volumen propio.
- Samsung no tiene Dolby Vision. Los archivos con una capa HDR10 o HLG de base se ven en HDR; los que no la traen (perfil 5) los convierte el servidor. Tampoco tiene DTS: lo convierte el servidor, igual que TrueHD y FLAC.
- Si pasás a otra app o entrada, el archivo original te espera 15 minutos. Si lo está convirtiendo el servidor, se cierra y queda guardado por dónde ibas.
- Si un video no arranca o se traba sin que la tele avise, se pide otra vez; si no hay caso, se cierra con un aviso y queda guardado por dónde ibas.
- En *Ajustes → Diagnóstico* están el modelo, cómo salió la última reproducción y los últimos problemas, sin tu servidor, tu usuario ni lo que viste.
- Volver, en Inicio, pregunta antes de salir, como pide Samsung.

## Qué se probó y qué no

**En Chrome, con una tele simulada**: las mismas pruebas que la versión de LG, más los códigos del control, las teclas del teclado en pantalla y el orden y el estado de cada llamada a AVPlay según la documentación de Samsung. Las pantallas también abren en Chromium 69 y 76, los motores de Tizen 5.5 y 6.

**En una tele real no se probó nada**. Falta, entre otras cosas: instalar el paquete firmado, la reproducción de verdad (MKV, HLS, HDR, 4K), que el video se vea detrás de los controles, el cambio de audio, la espera en segundo plano, el teclado en pantalla, la fluidez y la búsqueda de servidores en la red.

Si la probás, contá cómo te fue en [Issues](https://github.com/frandevaux/siesta/issues), con el año de la tele y una foto de *Ajustes → Diagnóstico*.

## Permisos

| Privilegio | Para qué |
|---|---|
| `internet` | Hablar con tu servidor |
| `tv.inputdevice` | Las teclas de reproducir, pausar, retroceder y adelantar |
| `productinfo` | Modelo y resolución de la pantalla |
| `network.public` | La IP de la tele, para buscar servidores en tu red |

## Compilar

Hace falta Node.js 22.15 o posterior. Desde esta carpeta:

```bash
npm install
npm run package    # deja dist/siesta-samsung.wgt, sin firmar
```

Para firmarla sin descomprimir nada, usá `dist/app` como carpeta.

El código es el de [`lg/src`](../lg/src). Cuando un módulo también está en `tizen/src`, reemplaza al de LG: `tv.js` (control remoto y datos de la tele), `video.js` (AVPlay), `player.js` (segundo plano y trabas), `profile.js` (formatos), `settings.js` (diagnóstico) y los textos que se agregan.

| Comando | Qué prueba |
|---|---|
| `npm test` | Formatos por año, teclas, textos y `config.xml` |
| `npm run e2e:tv` | Control remoto, teclado en pantalla y salida (necesita ffmpeg) |
| `npm run e2e:avplay` | Orden de llamadas a AVPlay, saltos, audio, segundo plano, errores, trabas y diagnóstico (necesita ffmpeg) |
| `npm run e2e:lg` | Las pruebas de LG sobre esta versión; una usa la [demo pública de Jellyfin](https://demo.jellyfin.org) (necesita ffmpeg) |
| `npm run e2e:engines -- RUTA` | Las pantallas en un Chromium viejo; ver `test/engines.mjs` |

## Licencia

GPL-3.0 o posterior; ver [LICENSE](../LICENSE). El código reutilizado está detallado en [NOTICE](NOTICE). Siesta no está afiliada al proyecto Jellyfin ni a Samsung.
