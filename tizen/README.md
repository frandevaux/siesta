# Siesta for Samsung

[Español](README.es.md)

An unofficial [Jellyfin](https://jellyfin.org) client for Samsung TVs with Tizen. It is the [LG version of Siesta](../lg/README.md) with its own player, remote control and format support for Samsung: same design, screens and behavior. The interface is in Spanish if the TV is in Spanish, and in English otherwise.

> **Not tested on a real TV yet.** It has only run in Chrome, against a simulated Samsung TV. See [what is left to test](#what-has-and-has-not-been-tested).

![Home, in the LG version](../lg/docs/inicio.jpg)

## Requirements

- A Samsung TV with **Tizen 5.5 or later** (2020 models onwards).
- A Jellyfin server.
- A computer on the same network and a free Samsung account, only to install it.

## Install

Siesta is not in the Samsung store. Samsung TVs only accept apps signed with a certificate tied to **your** Samsung account and **your** TV, so the `.wgt` comes unsigned and you sign it yourself.

**On the TV**

1. Open *Apps*, go to *App Settings* and enter `12345` with the remote.
2. Turn on *Developer mode*, type the IP address of your computer and restart the TV.
3. Write down the device ID (DUID): *Settings → Support → Contact Samsung → Unique Device ID*.

**On the computer**

1. Install [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html) with the *TV Extension*, the *Samsung Certificate Extension* and *Web CLI*.
2. In *Device Manager → Remote Device Manager*, add the TV with its IP address and port 26101, and connect it.
3. In *Certificate Manager*, create a **Samsung** certificate for **TV**. Sign in with your Samsung account and add the DUID of your TV. [Samsung explains each step](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html). Keep a backup: you need the same certificate to update the app.
4. Unzip `siesta-samsung.wgt` (it is a regular zip file) into a folder named `siesta`. Then sign, install and open it, with the profile name you chose and the TV name that `sdb devices` shows:

```bash
tizen package -t wgt -s PROFILE -- siesta
tizen install -t TV_NAME --name Siesta.wgt -- siesta
tizen run -t TV_NAME -p SiestaJfin.Siesta
```

Samsung also has a [Visual Studio Code extension](https://developer.samsung.com/smarttv/develop/tools/additional-tools/vscode/creating-certificates.html) that creates the certificate and connects to the TV without Tizen Studio.

If the TV answers `App install fail`, the usual cause is the certificate: check that it is a Samsung one, not a Tizen one, and that it includes the DUID.

## Differences from LG

- Video is played with AVPlay, Samsung's own player, the one Samsung recommends for 4K and for switching audio tracks. It has no slow motion or 1.25×, so there is **no speed setting**, and it cannot enlarge the picture, so there is no *Fill and crop*.
- The sleep timer stops the video but does not fade the volume first: AVPlay has no volume of its own.
- Samsung has no Dolby Vision. Files with an HDR10 or HLG base layer are shown in HDR; those without one (profile 5) are converted by the server. It has no DTS either: the server converts it, like TrueHD and FLAC.
- If you switch to another app or input, the original file waits for you for 15 minutes. If the server is converting it, playback closes and the position is saved.
- If a video doesn't start, or gets stuck without the TV reporting it, it is requested again; if that doesn't help, it closes with a message and your position is saved.
- *Settings → Diagnostics* shows the model, how the last playback went and the latest problems, without your server, your user or what you watched.
- Back on the home screen asks before leaving, as Samsung requires.

## What has and has not been tested

**In Chrome, with a simulated TV**: the same tests as the LG version, plus the remote's key codes, the on-screen keyboard keys, and the order and state of every AVPlay call according to Samsung's documentation. The screens also open in Chromium 69 and 76, the engines of Tizen 5.5 and 6.

**Nothing has been tested on a real TV**, including: installing the signed package, actual playback (MKV, HLS, HDR, 4K), video showing behind the controls, switching audio tracks, waiting in the background, the on-screen keyboard, performance and finding servers on the network.

If you try it, tell us how it went in [Issues](https://github.com/frandevaux/siesta/issues), with the TV's year and a photo of *Settings → Diagnostics*.

## Permissions

| Privilege | What for |
|---|---|
| `internet` | Talking to your server |
| `tv.inputdevice` | The play, pause, rewind and forward keys |
| `productinfo` | Model and screen resolution |
| `network.public` | The TV's IP address, to look for servers on your network |

## Build

You need Node.js 22.15 or later. From this folder:

```bash
npm install
npm run package    # creates dist/siesta-samsung.wgt, unsigned
```

To sign it without unzipping anything, use `dist/app` as the folder.

The code is that of [`lg/src`](../lg/src). When a module also exists in `tizen/src`, it replaces the LG one: `tv.js` (remote control and TV data), `video.js` (AVPlay), `player.js` (background and stalls), `profile.js` (formats), `settings.js` (diagnostics) and the extra texts.

| Command | What it tests |
|---|---|
| `npm test` | Format support by year, keys, texts and `config.xml` |
| `npm run e2e:tv` | Remote control, on-screen keyboard, leaving the app (needs ffmpeg) |
| `npm run e2e:avplay` | Order of AVPlay calls, seeking, audio, background, errors, stalls and diagnostics (needs ffmpeg) |
| `npm run e2e:lg` | The LG tests on this version; one of them uses the [public Jellyfin demo](https://demo.jellyfin.org) (needs ffmpeg) |
| `npm run e2e:engines -- PATH` | The screens in an old Chromium; see `test/engines.mjs` |

## License

GPL-3.0 or later; see [LICENSE](../LICENSE). Reused code is listed in [NOTICE](NOTICE). Siesta is not affiliated with the Jellyfin project or Samsung.
