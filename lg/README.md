# Siesta for LG

[Español](README.es.md)

An unofficial [Jellyfin](https://jellyfin.org) client for LG TVs with webOS. It is the web version of [Siesta for Google TV](../README.md), with the same design, screens and behavior. It is written in JavaScript without a framework and weighs about 250 KB. The interface is in Spanish if the TV is in Spanish, and in English otherwise.

> **Experimental.** It has been tested on a single LG TV, with webOS 26. See [what works there and what still needs testing](#testing-on-a-real-tv).

![Home](docs/inicio.jpg)

| | | |
|---|---|---|
| ![Movies](docs/peliculas.jpg) | ![Film page](docs/pelicula.jpg) | ![Player](docs/reproductor.jpg) |

## Requirements

- An LG TV with **webOS TV 6 or later** (2021 models onwards).
- A Jellyfin server. It is tested with Jellyfin 12.4.
- A computer on the same network, only to install it.

## Install

Siesta is not in the LG store. You install it with developer mode, which is free.

**On the TV**

1. Install **Developer Mode** from the app store and sign in with an [LG Developer](https://webostv.developer.lge.com) account.
2. Turn on *Dev Mode Status*. The TV restarts.
3. Open Developer Mode again and turn on *Key Server*. Keep the IP address and passphrase on screen.

**On the computer**

1. Install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases/latest) for Windows, macOS or Linux.
2. Add the TV with its IP address and passphrase.
3. Under *Apps*, choose to install a file and select `siesta-lg.ipk` from the [latest release](https://github.com/frandevaux/siesta/releases/latest).
4. Open Siesta on the TV and choose your server, or type its address. To sign in, enter the code in Jellyfin, under User → Quick Connect, or choose *Use password*. Siesta does not store the password.

The Developer Mode session **expires**. If you do not renew it from that app, the TV deletes whatever was installed this way.

**If the TV is rooted**, Dev Manager handles it too, with no session to renew. Homebrew Channel installs apps from repositories, and Siesta is not in any of them yet.

## Differences from Google TV

- The TV decodes the video. The server converts TrueHD, FLAC and, where LG does not support it, DTS.
- ASS subtitles are shown as plain text, without effects. PGS and DVD subtitles are burned in by the server, which has to transcode the video: they are part of the picture and do not move when the controls open.
- The sleep timer stops the video and leaves the player, but does not turn the TV off, because LG has no public API for that.
- There is no Siesta row on the TV's home screen, because LG has no public way to add one.
- There is no display refresh rate setting.
- Changing the playback speed makes the TV jump back a few seconds.
- It is designed to work with the Magic Remote pointer and wheel, not yet tested on a TV.

## Testing on a real TV

**Tested on an LG TV with webOS 26**: direct play, including HDR and AV1, seeking, text and ASS subtitles, subtitle sync and switching audio tracks.

**Still to be tested**:

- Other models and webOS versions, from webOS 6.
- Dolby Vision.
- A wider range of video converted by the server.
- The sleep timer's volume fade, holding OK on the remote, and the Magic Remote pointer.

If you try it, tell us how it went in [Issues](https://github.com/frandevaux/siesta/issues), with the model and webOS version.

## Build

You need Node.js 20 or later. From this folder:

```bash
npm install
npm run package    # creates dist/siesta-lg.ipk
```

To install and debug it from the command line, with the TV in developer mode:

```bash
npx ares-setup-device            # name "lg", TV IP, port 9922, user prisoner
npx ares-novacom --getkey -d lg  # asks for the passphrase
npm run install:tv -- -d lg
npm run launch -- -d lg
npm run debug -- -d lg           # Chrome inspector connected to the TV
```

### Tests

The `e2e` tests use the Chrome installed on your computer.

| Command | What it tests |
|---|---|
| `npm test` | Pure functions, and that translations are complete |
| `npm run e2e:nav` | Sign-in and navigation, against the [public Jellyfin demo](https://demo.jellyfin.org) |
| `npm run e2e:player` | Player, against a simulated server (needs ffmpeg) |
| `npm run e2e:seasons` | Single seasons in recent additions, and jumping between seasons |
| `npm run e2e:home` | Password sign-in, Home carousel, buttons and cards (needs ffmpeg) |
| `npm run e2e:videos` | Tab for concerts and other videos |
| `npm run e2e:languages` | Subtitle language and manually chosen tracks (needs ffmpeg) |
| `npm run e2e:subtitles` | That nothing covers the subtitles (needs ffmpeg) |
| `npm run e2e:ambient` | Shuffles, sleep timer and subtitle sync (needs ffmpeg) |
| `npm run e2e:english` | The interface in English |
| `npm run screenshots` | Retakes the screenshots on this page using the demo |

## License

GPL-3.0 or later; see [LICENSE](../LICENSE). Reused code is listed in [NOTICE](NOTICE). Screenshots come from the public Jellyfin demo; Caminandes is by the Blender Foundation (CC BY). Siesta is not affiliated with the Jellyfin project or LG.
