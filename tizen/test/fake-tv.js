/**
 * Una tele Samsung de mentira para Chrome: tizen y webapis, con un AVPlay que reproduce en un <video> de verdad y es
 * estricto con los estados según la documentación de Samsung. Las llamadas fuera de lugar quedan en tv.wrong.
 */
window.fakeTv = function (options) {
	const o = Object.assign({ version: '8.0', model: 'QN55Q80CAGXZD', uhd: true, uhd8k: false, ip: '', keys: null, tracks: null, idleSeek: true, seekDelay: 0 }, options)
	const tv = window.fake = { calls: [], wrong: [], registered: [], saver: null, exited: false, restore: 'ok', options: o, state: 'NONE' }
	const error = (name, message) => Object.assign(new Error(message || name), { name })
	const ALL = ['NONE', 'IDLE', 'READY', 'PLAYING', 'PAUSED'], OPEN = ALL.slice(1), RUN = ALL.slice(2)
	const ALLOWED = {
		open: ['NONE', 'IDLE'], close: ALL, prepareAsync: ['IDLE', 'READY'], play: RUN, pause: ['PLAYING', 'PAUSED'], stop: ALL, seekTo: OPEN,
		setListener: ALL, setDisplayRect: OPEN, setDisplayMethod: OPEN, setSilentSubtitle: OPEN, setStreamingProperty: ['IDLE'],
		setSelectTrack: ['PLAYING'], getTotalTrackInfo: ['PLAYING', 'PAUSED'], getCurrentStreamInfo: RUN,
		suspend: RUN, restoreAsync: ['NONE', 'PLAYING', 'PAUSED'], getState: ALL, getDuration: ALL, getCurrentTime: ALL,
	}
	// Mientras busca o prepara no admite nada; se deja preguntar y cerrar
	const ANYTIME = ['stop', 'close', 'getState', 'getDuration', 'getCurrentTime']
	let video = null, listener = {}, url = '', busy = '', start = 0, asleep = false, track = 0, serial = 0
	const say = (name, ...data) => { if (listener[name]) listener[name](...data) }

	/** Un error de los que AVPlay avisa por su cuenta. */
	tv.break = name => say('onerror', name)
	/** Se traba sin avisar. */
	tv.freeze = () => video.pause()
	const list = () => (o.tracks || ['und']).map((language, i) => ({ type: 'AUDIO', index: i + 1, extra_info: JSON.stringify({ language, channels: '2', fourCC: 'AACL' }) }))
	const real = {
		open(u) { url = u; start = 0; track = 0; tv.state = 'IDLE' },
		setListener(l) { listener = l },
		setDisplayRect(...r) { if (r.some(n => n < 0)) throw error('InvalidValuesError') ; tv.rect = r },
		setDisplayMethod(m) { if (!['PLAYER_DISPLAY_MODE_LETTER_BOX', 'PLAYER_DISPLAY_MODE_FULL_SCREEN', 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO'].includes(m)) throw error('TypeMismatchError'); tv.method = m; if (video) video.style.objectFit = /FULL/.test(m) ? 'fill' : 'contain' },
		setSilentSubtitle() {}, setStreamingProperty() {},
		prepareAsync(ok, bad) {
			const n = ++serial
			busy = 'prepareAsync'
			if (tv.hang) return // nunca contesta
			if (start && !o.idleSeek) { busy = ''; return setTimeout(() => bad(error('InvalidStateError'))) }
			say('onbufferingstart')
			video = document.createElement('video')
			video.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;z-index:-1'
			const v = video
			v.src = url.replace('master.m3u8', 'conversion.mp4') // Chrome no abre este HLS de mentira
			document.body.insertBefore(v, document.body.firstChild)
			const ready = () => {
				if (n !== serial) return
				busy = ''
				tv.state = 'READY'
				say('onbufferingcomplete')
				ok()
			}
			v.addEventListener('loadedmetadata', () => { if (start) { v.currentTime = start / 1000; v.addEventListener('seeked', ready, { once: true }) } else ready() }, { once: true })
			v.addEventListener('error', () => {
				if (n !== serial) return
				if (tv.state === 'IDLE') { busy = ''; bad(error('InvalidAccessError')) } else say('onerror', 'PLAYER_ERROR_NOT_SUPPORTED_FILE')
			})
			v.addEventListener('ended', () => { if (n === serial) say('onstreamcompleted') })
			let last = 0
			const tell = () => {
				if (n !== serial || tv.state !== 'PLAYING' || busy || asleep || Date.now() - last < 200) return
				last = Date.now()
				say('oncurrentplaytime', Math.round(v.currentTime * 1000))
			}
			v.addEventListener('playing', tell)
			v.addEventListener('timeupdate', tell)
		},
		play() { tv.state = 'PLAYING'; if (!tv.stuck) video.play().catch(() => {}) },
		pause() { tv.state = 'PAUSED'; video.pause() },
		seekTo(ms, ok, bad) {
			// Preguntas frecuentes de Samsung: no sirve para ir al instante cero
			if (!(ms > 0) || ms !== Math.round(ms)) throw error('InvalidValuesError', `seekTo(${ms})`)
			if (tv.state === 'IDLE') { start = ms; return }
			busy = 'seekTo'
			const n = serial
			if (tv.failSeek) return setTimeout(() => { busy = ''; bad(error('UnknownError')) }, 50)
			say('onbufferingstart')
			video.currentTime = ms / 1000
			video.addEventListener('seeked', () => setTimeout(() => {
				if (n !== serial) return
				busy = ''
				say('onbufferingcomplete')
				ok()
			}, o.seekDelay), { once: true })
		},
		stop() { serial++; busy = ''; tv.state = 'IDLE'; if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null } },
		close() { real.stop(); asleep = false; listener = {}; tv.state = 'NONE' },
		getState: () => tv.state,
		getDuration: () => (video && isFinite(video.duration) ? Math.round(video.duration * 1000) : 0),
		getCurrentTime: () => (video ? Math.round(video.currentTime * 1000) : 0),
		getTotalTrackInfo: () => [{ type: 'VIDEO', index: 0, extra_info: '{"fourCC":"H264","Width":"640","Height":"360"}' }, ...list()],
		getCurrentStreamInfo: () => [{ type: 'VIDEO', index: 0, extra_info: '{"fourCC":"H264","Width":"640","Height":"360"}' }, list()[track]],
		setSelectTrack(type, index) { if (tv.failTrack) throw error('UnknownError'); track = index - 1 },
		suspend() { asleep = true; tv.wasPlaying = tv.state === 'PLAYING'; video.pause() },
		restoreAsync(u, time, prepare, ok, bad) {
			if (tv.restore !== 'ok') return setTimeout(() => bad(error('InvalidAccessError')), 50)
			busy = 'restoreAsync'
			setTimeout(() => { busy = ''; asleep = false; if (tv.wasPlaying) video.play(); ok() }, 50)
		},
	}
	const avplay = {}
	for (const name of Object.keys(real)) avplay[name] = (...args) => {
		if (!name.startsWith('get')) tv.calls.push([name, ...args.filter(a => typeof a !== 'function' && !(a && typeof a === 'object'))])
		let why = ''
		if (!ALLOWED[name].includes(tv.state)) why = `en ${tv.state}`
		else if (busy && !ANYTIME.includes(name)) why = `durante ${busy}`
		else if (asleep && !['restoreAsync', 'stop', 'close'].includes(name)) why = 'en segundo plano'
		if (why) { tv.wrong.push(`${name} ${why}`); throw error('InvalidStateError', `${name} ${why}`) }
		return real[name](...args)
	}
	const CODES = { MediaPlayPause: 10252, MediaPlay: 415, MediaPause: 19, MediaStop: 413, MediaRewind: 412, MediaFastForward: 417, MediaTrackPrevious: 10232, MediaTrackNext: 10233, ...o.keys }
	const privileged = (name, f) => (...a) => { if ((o.denied || []).includes(name)) throw error('SecurityError'); return f(...a) }
	window.webapis = {
		avplay,
		appcommon: { AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 }, setScreenSaver(state, ok) { tv.saver = state; setTimeout(ok) } },
		productinfo: { getRealModel: privileged('productinfo', () => o.model), getModel: privileged('productinfo', () => o.model), isUdPanelSupported: privileged('productinfo', () => o.uhd), is8KPanelSupported: privileged('productinfo', () => o.uhd8k) },
		// Las pruebas de LG simulan la red de su tele: vale la misma IP
		network: { getIp: privileged('network', () => o.ip || (window.PalmServiceBridge ? '192.168.1.7' : '')), addNetworkStateChangeListener: privileged('network', f => { tv.network = f; return 1 }) },
	}
	window.tizen = {
		systeminfo: { getCapability: k => { if (k !== 'http://tizen.org/feature/platform.version') throw error('NotFoundError'); return o.version } },
		tvinputdevice: {
			registerKey(name) { if (CODES[name] == null) throw error('InvalidValuesError'); tv.registered.push(name) },
			getKey: name => ({ name, code: CODES[name] }),
		},
		application: { getCurrentApplication: () => ({ exit() { tv.exited = true } }) },
	}
}
