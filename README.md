# Butaca

Cliente **no oficial** de [Jellyfin](https://jellyfin.org) para Google TV y Android TV. Nativo en Kotlin, liviano y pensado para equipos con poca memoria. La interfaz está en español.

*Unofficial, lightweight Jellyfin client for Google TV / Android TV. Spanish UI only for now.*

## Qué hace

- Inicio con "Seguir viendo", novedades, favoritos y colecciones. Pestañas de películas, series, colecciones y búsqueda, con filtros.
- Una fila en la pantalla principal de la tele, con lo que estás viendo y lo agregado recientemente.
- **Mezclar**: series y colecciones al azar y sin fin, para dejar de fondo. No usa subtítulos y no toca lo visto ni el avance.
- **Temporizador**: frena la reproducción al terminar el video o a los 30, 60 o 90 minutos, y puede apagar la tele.
- Reproducción directa siempre que se pueda. Si falla, le pide al servidor que reempaquete el archivo y, en último caso, que lo recodifique.
- Subtítulos con tamaño y sincronización ajustables, elección de audio, capítulos, miniaturas al adelantar, salto de intros, velocidad, calidad y ajuste de la frecuencia de la pantalla.

## Requisitos

- Android TV o Google TV con Android 8 o posterior.
- Un servidor Jellyfin con Quick Connect activado: es la única forma de iniciar sesión. Se desarrolla contra Jellyfin 12.4.

## Compilar

Hacen falta JDK 21 y el SDK de Android (API 35).

```bash
./gradlew :butaca:testReleaseUnitTest :butaca:assembleRelease
```

Los APK quedan en `butaca/build/outputs/apk/release/`, uno por procesador. El Chromecast con Google TV usa `armeabi-v7a`.

### Firmar para publicar

Sin configuración, el APK se firma con la clave de debug de la máquina, que sirve solo para probar. Para publicar, creá una clave y guardá una copia: sin ella no se pueden publicar actualizaciones.

```bash
keytool -genkeypair -v -keystore butaca.jks -alias butaca -keyalg RSA -keysize 4096 -validity 10000
```

Después creá `keystore.properties` en la raíz. Los dos archivos están ignorados por git.

```properties
storeFile=butaca.jks
storePassword=...
keyAlias=butaca
keyPassword=...
```

## Permisos

| Permiso | Para qué |
|---|---|
| Red | Hablar con tu servidor. La app no se conecta a ningún otro lado. |
| Guía de TV | Publicar la fila en la pantalla principal. |
| Administrador del dispositivo (opcional) | Que el temporizador apague la pantalla. Se activa y se quita desde Ajustes, y solo permite eso. Hay que quitarlo antes de desinstalar la app. |

La app acepta servidores sin HTTPS porque es lo habitual en una red local. Si entrás desde afuera de tu casa, usá HTTPS.

## Licencia

GPL-3.0 o posterior; ver [LICENSE](LICENSE). Los componentes de terceros están en [NOTICE](NOTICE). Butaca no está afiliada al proyecto Jellyfin.
