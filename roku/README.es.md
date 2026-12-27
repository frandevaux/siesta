# Siesta para Roku

[English](README.md)

Cliente no oficial de [Jellyfin](https://jellyfin.org) para Roku. Sigue el diseño y el comportamiento de [Siesta para Google TV](../README.es.md) y para [LG](../lg/README.es.md). Es un canal nativo, hecho con SceneGraph y BrighterScript, y pesa unos 450 KB. La interfaz está en español si el Roku está en español y, si no, en inglés.

> **Sin probar en un Roku.** Hasta ahora corrió solo en un simulador, que no reproduce video. Más abajo está [lo que se probó y lo que falta](#pruebas-en-un-roku-real).

![Inicio](docs/inicio.jpg)

| | |
|---|---|
| ![Películas](docs/peliculas.jpg) | ![Ficha de una película](docs/pelicula.jpg) |

## Requisitos

- Un Roku conectado a la misma red que la computadora. La app está pensada para 1080p.
- Un servidor Jellyfin.
- Una computadora con navegador, solo para instalarla.

## Instalar

Siesta no está en la tienda de Roku. Se instala con el modo desarrollador, que es gratis y admite una sola app a la vez: si ya tenías otra instalada así, la reemplaza.

**En el Roku**

1. Con el control, apretá en orden: Inicio tres veces, Arriba dos veces, Derecha, Izquierda, Derecha, Izquierda, Derecha.
2. Anotá la dirección que aparece, por ejemplo `http://192.168.1.50`, y elegí activar el instalador.
3. Aceptá la licencia y elegí una contraseña. El Roku se reinicia.

**En la computadora**

1. Armá `siesta-roku.zip` como se indica en [Compilar](#compilar).
2. Abrí en el navegador la dirección que anotaste. El usuario es `rokudev` y la contraseña, la que elegiste.
3. Subí el zip y tocá *Install*. Siesta se abre sola.
4. Elegí tu servidor o escribí su dirección; el puerto y `http://` son opcionales. Para entrar, ingresá el código en Jellyfin, en Usuario → Quick Connect, o elegí *Usar contraseña*. Siesta no guarda la contraseña.

## Control remoto

- **OK** mantenido o **\***: más opciones.
- **Reproducir** abre lo que está enfocado y, durante el video, pausa.
- **Izquierda y derecha**, o **retroceder y adelantar**, mueven el video. Mantenerlos acelera.
- **Repetición instantánea** retrocede lo elegido en Ajustes.

## Diferencias con Google TV

- El video lo decodifica el Roku. Lo que no acepta lo convierte el servidor.
- Los subtítulos ASS se ven como texto simple, sin efectos. Los PGS y los de DVD los incrusta el servidor, que para eso recodifica el video.
- Si no se puede reconocer con seguridad la pista de audio elegida, el servidor reempaqueta el video con esa sola.
- El temporizador frena el video y sale del reproductor, pero no apaga la tele.
- No están la velocidad de reproducción, el zoom de la imagen, el ajuste de la frecuencia de la pantalla ni la fila en el inicio de la tele.
- Los servidores con certificado propio (https sin una autoridad reconocida) no funcionan.

## Pruebas en un Roku real

**Probado en el simulador, contra un servidor falso**: ingreso con contraseña y Quick Connect, sesión recordada, navegación, búsqueda, favoritos, ajustes, qué se le pide al servidor para reproducir y los avisos de avance y de final. También la búsqueda de servidores en una red simulada, los cortes de red, los videos que no arrancan o se traban, el temporizador y las miniaturas. El video está imitado: no se decodifica nada.

**Falta probar**:

- Todo lo que sea video de verdad: reproducción directa, HLS, HDR, Dolby Vision, sonido envolvente, cambio de pista de audio y precisión al adelantar.
- Que el perfil armado con lo que informa cada modelo sea correcto.
- La fluidez y la memoria, sobre todo en los Roku más baratos.
- La búsqueda de servidores en una red de verdad y los servidores con https.
- El teclado y el control de Roku reales.

Si la probás, contá cómo te fue en [Issues](https://github.com/frandevaux/siesta/issues), con el modelo y la versión de Roku OS.

## Compilar

Hace falta Node.js; se probó con la versión 24. Desde esta carpeta:

```bash
npm install
npm run package    # deja dist/siesta-roku.zip
```

La consola del canal se ve con `telnet 192.168.1.50 8085`.

| Comando | Qué hace |
|---|---|
| `npm run package` | Valida el código y arma el zip |
| `npm test` | Prueba la lógica y recorre la app en el simulador (menos de dos minutos) |
| `npm run screenshots` | Rehace las capturas de esta página con la demo |
| `npm run images` | Rehace los íconos y los gráficos |

Para sumar un idioma, copiá `app/lib/texts/en.bs`, traducilo y agregalo en `app/lib/texts.bs`.

## Licencia

GPL-3.0 o posterior; ver [LICENSE](../LICENSE). El código reutilizado está detallado en [NOTICE](NOTICE). Las capturas son de la demo pública de Jellyfin; Caminandes es de la Blender Foundation (CC BY). Siesta no está afiliada al proyecto Jellyfin ni a Roku.
