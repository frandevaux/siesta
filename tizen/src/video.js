import { sameLanguage, tvOrder as mainFirst } from '../../lg/src/languages.js'
import { tv } from './tv.js'

/** AVPlay solo acelera por enteros, saltando y sin sonido, y no puede agrandar la imagen fuera de la pantalla. */
export const SPEEDS = [1]
export const ZOOMS = [['zoom_original', 'contain'], ['zoom_stretch', 'fill']]

const MODES = { contain: 'PLAYER_DISPLAY_MODE_LETTER_BOX', fill: 'PLAYER_DISPLAY_MODE_FULL_SCREEN' }
/** Lo que se espera una respuesta de AVPlay antes de seguir sin ella. */
const PATIENCE = 20000
/** AVPlay no acepta saltar al instante cero (preguntas frecuentes de Samsung). */
const FIRST = 1000
/** Los códigos de MediaError que entiende el reproductor. */
const NETWORK = 2, UNSUPPORTED = 4

export const setZoom = (video, zoom) => video.fit(zoom)

/** Pistas de audio en el orden de AVPlay, que es el del archivo, salvo que los idiomas digan otra cosa. */
export function tvOrder(audio, tracks) {
	const fits = audio.every((a, i) => !a.language || !tracks[i].language || sameLanguage(a.language, tracks[i].language))
	return fits ? audio : mainFirst(audio, tracks)
}

function saver(on) {
	try {
		const { appcommon } = window.webapis
		appcommon.setScreenSaver(appcommon.AppCommonScreenSaverState[on ? 'SCREEN_SAVER_ON' : 'SCREEN_SAVER_OFF'], () => {}, () => {})
	} catch (e) { console.warn('Sin protector de pantalla', e && e.name) }
}

const quietly = f => { try { return f() } catch (e) { console.warn('AVPlay', e && e.name, e && e.message) } }

/**
 * AVPlay con la forma de un elemento <video>, para que el reproductor sea el mismo que en LG. AVPlay es uno solo para
 * toda la app, exige un orden de llamadas y no admite ninguna mientras busca: acá se anota lo que se quiere y
 * settle() lo va pidiendo cuando se puede. Los eventos son solo los que usa player.js.
 */
export function newVideo(startMs = 0) {
	const av = window.webapis.avplay
	const view = document.createElement('object')
	view.type = 'application/avplayer'
	const listeners = {}
	let url = '', zoom = 'contain'
	/** Preparado; ya avanzó; esperando una respuesta; en segundo plano; con un error; cerrado. */
	let ready = false, begun = false, busy = false, asleep = false, broken = false, gone = false
	let ended = false, playing = false
	/** Destino de la búsqueda pedida y de la que está en curso. */
	let wanted = null, going = null
	let track = null, chosen = null, tracks = null
	let at = startMs
	/** El comienzo ya se pidió antes de preparar; hubo que abrir otra vez sin eso. */
	let placed = false, insisted = false
	let starting = 0, patience = 0

	const emit = type => { if (!gone) for (const f of listeners[type] || []) f({ type }) }
	const state = () => quietly(() => av.getState()) || 'NONE'

	function fail(error) {
		if (gone || broken) return
		at = position()
		broken = true
		const name = String((error && error.name) || error)
		// Antes de empezar, "sin conexión" puede ser que el servidor no quiso dar ese archivo: se prueba con otra forma de pedirlo
		view.error = { code: begun && /CONNECTION/.test(name) ? NETWORK : UNSUPPORTED, message: name }
		emit('error')
	}

	/** Llama a algo que contesta después; mientras tanto no se le pide nada más a AVPlay. */
	function wait(call, then) {
		busy = true
		let answered = false
		const answer = error => {
			if (answered) return
			answered = true
			clearTimeout(patience)
			busy = false
			if (!gone) then(error)
		}
		patience = setTimeout(() => answer({ name: 'sin respuesta' }), PATIENCE)
		try { call(() => answer(), e => answer(e || { name: 'error' })) } catch (e) { answer(e) }
	}

	function open() {
		if (gone) return
		try {
			av.open(url)
			av.setListener({
				onbufferingstart: () => emit('waiting'),
				onbufferingcomplete: () => { if (begun && !busy) emit(playing ? 'playing' : 'seeked') },
				oncurrentplaytime: ms => {
					if (gone || busy || asleep) return
					at = Number(ms) || at
					begin()
					emit('timeupdate')
				},
				onstreamcompleted: view.finish,
				onerror: fail,
			})
			av.setDisplayRect(0, 0, 1920, 1080)
			view.fit(zoom)
			// Los subtítulos los dibuja la app
			quietly(() => av.setSilentSubtitle(true))
			if (tv.uhd && /\.m3u8/i.test(url)) quietly(() => av.setStreamingProperty('ADAPTIVE_INFO', `FIXED_MAX_RESOLUTION=${tv.uhd8k ? '7680x4320' : '3840x2160'}`))
			// Pedida antes de preparar no se baja el principio, y al servidor no se le hace convertir dos veces
			if (startMs > 0 && !insisted) quietly(() => { av.seekTo(Math.round(Math.max(FIRST, startMs)), () => {}, () => {}); placed = true })
			av.prepareAsync(prepared, unprepared)
		} catch (e) { fail(e) }
	}

	/** Si no aceptó preparar con la búsqueda recién pedida, se abre de nuevo y se busca después. */
	function unprepared(error) {
		if (gone || ready || !placed || !/InvalidState|InvalidAccess/.test(error && error.name)) return fail(error)
		placed = false
		insisted = true
		quietly(() => av.stop())
		quietly(() => av.close())
		open()
	}

	function prepared() {
		if (gone || broken) return
		ready = true
		document.documentElement.classList.add('video')
		emit('loadedmetadata')
		settle()
	}

	/** El video está andando de verdad. Recién ahí AVPlay sabe las pistas y la posición. */
	function begin() {
		if (begun || gone || broken || !playing) return
		begun = true
		clearTimeout(starting)
		emit('playing')
	}

	/** Lleva a AVPlay a lo que se quiere, de a un paso. */
	function settle() {
		if (!ready || busy || asleep || broken || gone || ended) return
		const running = state() === 'PLAYING'
		if (!playing && running) {
			quietly(() => av.pause())
			saver(true)
			emit('pause')
		}
		if (wanted != null) {
			going = wanted
			wanted = null
			return wait((done, failed) => av.seekTo(Math.round(Math.max(FIRST, going)), done, failed), error => {
				if (error) console.warn('No se pudo buscar', error.name)
				else at = going
				going = null
				emit('seeked')
				settle()
			})
		}
		if (playing && !running) {
			try { av.play() } catch (e) { return fail(e) }
			saver(false)
			if (begun) emit('playing')
			else { clearTimeout(starting); starting = setTimeout(begin, 3000) }
		}
		// El audio solo se puede cambiar con el video andando
		if (track != null && begun && playing && !gone && !broken) {
			const index = track
			track = null
			try { av.setSelectTrack('AUDIO', index); chosen = index } catch (e) { fail(e) }
		}
	}

	function position() {
		if (wanted != null) return wanted
		if (going != null) return going
		if (begun && !asleep && !broken && !ended && !gone) at = quietly(() => av.getCurrentTime()) || at
		return at
	}

	function currentTrack() {
		if (track != null) return track
		if (chosen != null) return chosen
		const now = (quietly(() => av.getCurrentStreamInfo()) || []).find(s => s.type === 'AUDIO')
		return now ? now.index : null
	}

	function audioTracks() {
		if (tracks || !begun || asleep) return tracks
		const found = (quietly(() => av.getTotalTrackInfo()) || []).filter(s => s.type === 'AUDIO' && s.index >= 0)
		if (!found.length) return null
		return tracks = found.sort((a, b) => a.index - b.index).map(s => {
			const { language } = quietly(() => JSON.parse(s.extra_info)) || {}
			return {
				language: /^(und|unknown)?$/i.test((language || '').trim()) ? '' : language.trim(),
				get enabled() { return currentTrack() === s.index },
				// Prender una apaga la otra
				set enabled(on) { if (on) { track = s.index; settle() } },
			}
		})
	}

	const define = (name, get, set) => Object.defineProperty(view, name, { configurable: true, get, set })
	define('src', () => url, v => { url = v; Promise.resolve().then(open) }) // después de que entre en la página
	define('currentTime', () => position() / 1000, s => {
		const ms = s * 1000
		if (placed && !begun && Math.abs(ms - startMs) < 1) return
		ended = false
		wanted = ms
		emit('seeking')
		settle()
	})
	define('duration', () => (ready && !gone && !asleep && !broken && quietly(() => av.getDuration())) / 1000 || NaN)
	define('paused', () => !playing)
	define('ended', () => ended)
	define('readyState', () => (ready ? 4 : 0))
	define('audioTracks', audioTracks)
	// AVPlay no dice cuánto tiene descargado
	view.buffered = { length: 0 }
	// No hay volumen propio de la app: solo el de la tele, que no se toca
	view.volume = view.playbackRate = 1

	view.addEventListener = (type, f) => { (listeners[type] = listeners[type] || []).push(f) }
	view.play = () => { playing = true; settle() }
	view.pause = () => { playing = false; settle() }
	view.fit = mode => {
		zoom = mode
		if (url && !gone && !asleep && state() !== 'NONE') quietly(() => av.setDisplayMethod(MODES[mode]))
	}
	view.finish = () => {
		if (gone || ended) return
		ended = true
		playing = false
		saver(true)
		emit('ended')
	}
	/** Lo que la tele dice que está reproduciendo, para el diagnóstico: "H264 1920×1080 · AC3". */
	view.describe = () => (quietly(() => av.getCurrentStreamInfo()) || []).filter(s => /VIDEO|AUDIO/.test(s.type)).map(s => {
		const { fourCC, Width, Height } = quietly(() => JSON.parse(s.extra_info)) || {}
		return [fourCC, Width && Height && `${Width}×${Height}`].filter(Boolean).join(' ')
	}).filter(Boolean).join(' · ')
	/** Suelta el decodificador, como load() sin dirección en un <video>. */
	view.load = () => {
		if (gone) return
		gone = true
		clearTimeout(starting)
		clearTimeout(patience)
		quietly(() => av.stop())
		quietly(() => av.close())
		saver(true)
		document.documentElement.classList.remove('video')
	}

	/** Al pasar a segundo plano. Devuelve false si AVPlay no está en condiciones de guardar dónde iba. */
	view.suspend = () => {
		if (!begun || busy || broken || ended || gone) return false
		position()
		try { av.suspend() } catch (e) { return false }
		asleep = true
		saver(true)
		return true
	}
	view.resume = () => {
		if (!asleep || busy || gone) return
		wait((done, failed) => {
			if (av.restoreAsync) av.restoreAsync(url, 0, false, done, failed)
			else { av.restore(url, 0, false); done() }
		}, error => {
			asleep = false
			// La red puede tardar en volver: se espera y se pide otra vez, en el mismo lugar
			if (error) { broken = true; view.error = { code: NETWORK, message: error.name }; return emit('error') }
			const running = state() === 'PLAYING'
			settle()
			if (playing && running) { saver(false); emit('playing') }
			if (!playing) emit('seeked')
		})
	}
	return view
}
