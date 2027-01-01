<p align="center"><img src="docs/siesta.png" width="420" alt="Siesta"></p>

<p align="center">A lightweight <a href="https://jellyfin.org">Jellyfin</a> client for Google TV, Android TV and LG webOS.</p>

<p align="center">
<a href="https://github.com/frandevaux/siesta/releases/latest"><b>Download</b></a> ·
<a href="#install">Install</a> ·
<a href="#build">Build</a> ·
<a href="README.es.md">Español</a>
</p>

![Home screen with a featured film and the Continue watching row](docs/inicio.jpg)

Siesta is an **unofficial** app written in Kotlin with native views, made for devices with little memory such as the Chromecast with Google TV. The APK is 6 to 7 MB. The interface follows the language of your TV: Spanish if the TV is in Spanish, English otherwise.

There are versions for other TVs too, all **experimental**:

| Version | Status |
|---|---|
| [LG](lg/README.md), webOS 6 or later | Ready to download. Earlier versions ran on a single LG TV, with webOS 26; 0.8.0 has only been tested in a browser. |
| [Samsung](tizen/README.md), 2020 models or later | Never tested on a real TV, only in a browser with a simulated one. You have to build it and sign it with your own Samsung certificate. |
| [Roku](roku/README.md) | Never tested on a real Roku, only in a simulator that doesn't play video. You have to build it. |

If you have a Samsung TV or a Roku and want to try it, [tell us how it went](https://github.com/frandevaux/siesta/issues).

| | |
|---|---|
| ![Movies grid with sorting and filters](docs/peliculas.jpg) | ![Film page](docs/pelicula.jpg) |
| ![Series page with the Shuffle button](docs/serie.jpg) | ![Player with its controls open](docs/reproductor.jpg) |

![Siesta row on the Google TV home screen](docs/google-tv.jpg)

## What it does

This is what it does on Google TV and Android TV. The other versions have some differences, listed in their own pages: [LG](lg/README.md#differences-from-google-tv), [Samsung](tizen/README.md) and [Roku](roku/README.md).

- **Home** with what you are watching, recent additions, favorites and collections, plus a carousel that suggests different titles each time you open the app, with the critics' score if your server has it. There are tabs for movies, shows, collections and search, with filters by genre and unwatched, and sorting by Rotten Tomatoes or audience rating among others.
- **Always up to date**: what you add to the server shows up within a minute, without restarting the app. You can also refresh from Settings.
- **Concerts and other videos**: a home video or music video library gets its own tab, named as in your server, with a button to shuffle it all. If you have several, they share a *Videos* tab.
- **Google TV row** with what you left halfway and what was added recently, without opening the app.
- **Shuffle**: plays a series, collection or video library in random order, endlessly, as background TV. It uses no subtitles and leaves your watched status and progress alone.
- **Sleep timer**: stops at the end of the video or after 30, 60 or 90 minutes. If you allow it, it also turns the TV off.
- **Direct play** whenever possible. If that fails, it asks the server to remux the file and, as a last resort, to transcode it. The quality menu tells you which one you are watching. In direct play the app draws text, ASS and PGS subtitles itself, so turning them on does not force a transcode.
- **In the player**: a default subtitle language (Latin American and European Spanish are separate options), subtitle size and sync, audio track selection, chapters, thumbnails while seeking, intro skipping, speed, quality and display refresh rate matching.

## Install

You need a TV or streaming device with Android 8 or later (or an LG TV with webOS 6) and a Jellyfin server. You can sign in with Quick Connect or with your username and password. Siesta is tested with Jellyfin 12.4 on a Chromecast with Google TV, including Dolby Vision and PGS subtitles.

| File | Device |
|---|---|
| [`siesta-arm32.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm32.apk) | Chromecast with Google TV and most TVs. If in doubt, start with this one. |
| [`siesta-arm64.apk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-arm64.apk) | Devices running 64-bit Android. Not yet tested on a real one. |
| [`siesta-lg.ipk`](https://github.com/frandevaux/siesta/releases/latest/download/siesta-lg.ipk) | LG TVs with webOS 6 or later. Experimental; follow [these steps](lg/README.md#install). |

**From the TV**, with the [Downloader](https://play.google.com/store/apps/details?id=com.esaba.downloader) app:

1. Install Downloader from Google Play and allow it to install unknown apps.
2. Open `github.com/frandevaux/siesta/releases/latest` and pick the APK.
3. Open Siesta, choose your server (the app looks for it on your network) or type its address, and enter the code in Jellyfin, under User → Quick Connect. If you prefer, choose "Use password".

**From a computer**, with debugging enabled on the TV:

```bash
adb connect TV_IP:PORT
adb install -r siesta-arm32.apk
```

New versions install over the old one and keep you signed in. From 0.9.0 on, you can update on Google TV and Android TV from **Settings → Check for updates**: the app downloads the new version from GitHub and Android asks you to confirm. The first time, you have to allow Siesta to install apps.

## Permissions and privacy

The app only connects to your server. While you choose one, it also looks for Jellyfin servers on your home network, and it contacts GitHub only when you check for updates. It has no ads and no usage tracking.

| Permission | What for |
|---|---|
| Network | Talking to your server. |
| TV guide | Publishing the row on the home screen. |
| Install apps (optional) | Updating from Settings. Android asks for confirmation every time. |
| Device administrator (optional) | Letting the sleep timer turn the screen off. You turn it on and off in Settings. Remove it before uninstalling the app. |

It accepts servers without HTTPS because that is common on a home network. Without HTTPS your password travels unencrypted, so use HTTPS if you connect from outside your home. The app stores the session, never the password.

## Build

You need JDK 21 and the Android SDK (API 35).

```bash
./gradlew :app:testReleaseUnitTest :app:assembleRelease
```

The APKs are written to `app/build/outputs/apk/release/`. The other versions are built separately, from [`lg/`](lg/README.md#build), [`tizen/`](tizen/README.md) and [`roku/`](roku/README.md).

<details>
<summary>Sign with your own key</summary>

With no configuration, the APK is signed with your machine's debug key. To use another one, create it and keep a backup, because you cannot publish updates without it:

```bash
keytool -genkeypair -v -keystore siesta.jks -alias siesta -keyalg RSA -keysize 4096 -validity 10000
```

Then create `keystore.properties` in the root folder. Git ignores both files.

```properties
storeFile=siesta.jks
storePassword=...
keyAlias=siesta
keyPassword=...
```

</details>

## Translate

Translations and corrections are welcome as pull requests or [issues](https://github.com/frandevaux/siesta/issues).

- **Google TV and Android TV**: copy `app/src/main/res/values/strings.xml` to `values-xx/strings.xml`, where `xx` is the language code, translate it, and add the language to `app/src/main/res/xml/locales.xml`.
- **LG and Samsung**: copy `lg/src/texts/en.js` to `xx.js`, translate it, and add it to `LANGUAGES` in `lg/src/texts.js`. Samsung has a few texts of its own in `tizen/src/texts`.
- **Roku**: copy `roku/app/lib/texts/en.bs`, translate it, and add it to `roku/app/lib/texts.bs`.

The tests check that no text or placeholder is missing. Code comments and commit messages are in Spanish; issues are fine in either language.

## License

GPL-3.0 or later; see [LICENSE](LICENSE). Siesta reuses code from [DUNE](https://github.com/Sam42a/DUNE) and [Jellyfin for Android TV](https://github.com/jellyfin/jellyfin-androidtv). The details and third-party components are listed in [NOTICE](NOTICE), [lg/NOTICE](lg/NOTICE), [tizen/NOTICE](tizen/NOTICE) and [roku/NOTICE](roku/NOTICE).

Screenshots come from the [public Jellyfin demo](https://demo.jellyfin.org). Caminandes is by the Blender Foundation (CC BY). Siesta is not affiliated with the Jellyfin project, LG, Samsung or Roku.
