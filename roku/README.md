# Siesta for Roku

[Español](README.es.md)

An unofficial [Jellyfin](https://jellyfin.org) client for Roku. It follows the design and behavior of [Siesta for Google TV](../README.md) and for [LG](../lg/README.md). It is a native channel, written with SceneGraph and BrighterScript, and weighs about 450 KB. The interface is in Spanish if the Roku is in Spanish, and in English otherwise.

> **Not tested on a Roku.** So far it has only run in a simulator, which does not play video. See [what was tested and what is missing](#testing-on-a-real-roku).

![Home](docs/inicio.jpg)

| | |
|---|---|
| ![Movies](docs/peliculas.jpg) | ![Film page](docs/pelicula.jpg) |

## Requirements

- A Roku on the same network as the computer. The app is designed for 1080p.
- A Jellyfin server.
- A computer with a browser, only to install it.

## Install

Siesta is not in the Roku store. You install it with developer mode, which is free and holds one app at a time: it replaces any other app installed this way.

**On the Roku**

1. On the remote, press in order: Home three times, Up twice, Right, Left, Right, Left, Right.
2. Write down the address on screen, for example `http://192.168.1.50`, and choose to enable the installer.
3. Accept the license and choose a password. The Roku restarts.

**On the computer**

1. Create `siesta-roku.zip` as described in [Build](#build).
2. Open the address you wrote down in a browser. The user is `rokudev`, with the password you chose.
3. Upload the zip and select *Install*. Siesta opens by itself.
4. Choose your server or type its address; the port and `http://` are optional. To sign in, enter the code in Jellyfin, under User → Quick Connect, or choose *Use password*. Siesta does not store the password.

## Remote

- Hold **OK**, or press **\***, for more options.
- **Play** opens the focused item and, during a video, pauses it.
- **Left and right**, or **rewind and fast forward**, move through the video. Hold them to go faster.
- **Instant replay** skips back by the amount chosen in Settings.

## Differences from Google TV

- The Roku decodes the video. The server converts whatever it does not accept.
- ASS subtitles are shown as plain text, without effects. PGS and DVD subtitles are burned in by the server, which has to transcode the video.
- If the chosen audio track cannot be identified with certainty, the server repackages the video with that track only.
- The sleep timer stops the video and leaves the player, but does not turn the TV off.
- There is no playback speed, picture zoom, display refresh rate setting or row on the TV's home screen.
- Subtitles start in Latin American Spanish if the Roku is in Spanish. In any other language they start turned off. You can change this in Settings.
- Servers with a self-signed certificate do not work.

## Testing on a real Roku

**Tested in the simulator, against a fake server**: password and Quick Connect sign-in, remembered session, navigation, search, favorites, settings, what it asks the server to play, and the progress and stop reports. Video is imitated: nothing is decoded.

**Still to be tested**:

- Everything that involves real video: direct play, HLS, HDR, Dolby Vision, surround sound, switching audio tracks and seek accuracy.
- That the profile built from what each model reports is correct.
- Smoothness and memory, especially on the cheapest Rokus.
- Finding servers on the network, and servers with https.
- The real Roku keyboard and remote.

If you try it, tell us how it went in [Issues](https://github.com/frandevaux/siesta/issues), with the model and Roku OS version.

## Build

You need Node.js; it was tested with version 24. From this folder:

```bash
npm install
npm run package    # creates dist/siesta-roku.zip
```

The channel's console is at `telnet 192.168.1.50 8085`.

| Command | What it does |
|---|---|
| `npm run package` | Validates the code and creates the zip |
| `npm test` | Tests the logic and walks through the app in the simulator (about four minutes) |
| `npm run screenshots` | Retakes the screenshots on this page using the demo |
| `npm run images` | Redraws the icons and graphics |

To add a language, copy `app/lib/texts/en.bs`, translate it and add it to `app/lib/texts.bs`.

## License

GPL-3.0 or later; see [LICENSE](../LICENSE). Reused code is listed in [NOTICE](NOTICE). Screenshots come from the public Jellyfin demo; Caminandes is by the Blender Foundation (CC BY). Siesta is not affiliated with the Jellyfin project or Roku.
