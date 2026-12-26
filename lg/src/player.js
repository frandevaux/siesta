import * as api from './api.js'
import { appear, el, focus, focused, hasFocus, Panel, pill, step, toast } from './dom.js'
import { inLanguage, spokenLanguage, tvOrder } from './languages.js'
import { clock, reshuffle, shiftLabel, TICKS_PER_MS } from './models.js'
import { needsRemux, prefs, setNeedsRemux } from './prefs.js'
import { buildProfile } from './profile.js'
import { qualities } from './settings.js'
import { parseAss, parseVtt } from './subtitles.js'
import { decimal, t } from './texts.js'
import { tv } from './tv.js'

const STARTED = '', PROGRESS = '/Progress', STOPPED = '/Stopped'
const AUTO = ['Intro', 'Recap', 'Commercial']
const SKIPPABLE = [...AUTO, 'Outro', 'Preview']
const OPEN_TIMEOUT = 25000
const AT_END = -1
/** MediaError.MEDIA_ERR_NETWORK */
const NETWORK = 2

const toTrack = o => ({
	index: o.Index, type: o.Type, language: o.Language || null, title: o.DisplayTitle || o.Language || t('track_n', o.Index),
	external: !!o.IsExternal, delivery: o.DeliveryMethod, deliveryUrl: o.DeliveryUrl, codec: (o.Codec || '').toLowerCase(), forced: !!o.IsForced, main: !!o.IsDefault,
})

/** Lo que el servidor decidió para este video: directo, remux o transcodificado. */
async function resolve(id, startMs, audio, subtitle, mode, bitrate, file) {
	const video = document.createElement('video')
	// LG quitó DTS entre 2020 y 2022 (webOS 5 a 22), aunque el navegador diga otra cosa
	const dts = tv.version >= 23 && !!(video.canPlayType('video/mp4; codecs="dts-"') || video.canPlayType('video/mp4; codecs="dts+"'))
	const profile = buildProfile({ version: tv.version, dolbyVision: tv.dolbyVision, dts })
	const ask = source => api.playbackInfo(id, { profile, startMs, audio, subtitle, source, mode, bitrate })
	// El archivo principal lleva el mismo id que el título; si no fuera así, se averigua cuál es y se vuelve a pedir
	let info = await ask(file || id)
	if (!(info.MediaSources || []).length) {
		info = await ask()
		const found = (info.MediaSources || [])[0]
		if (found) info = await ask(found.Id)
	}
	if (info.ErrorCode) throw new Error(t('server_answered', info.ErrorCode))
	const source = (info.MediaSources || [])[0]
	if (!source) throw new Error(t('no_video_file'))
	const tracks = (source.MediaStreams || []).map(toTrack)
	const s = {
		reasons: (/[?&]TranscodeReasons=([^&]*)/i.exec(source.TranscodingUrl || '') || [])[1] || '',
		itemId: id, sourceId: source.Id, session: info.PlaySessionId,
		audio: tracks.filter(t => t.type === 'Audio' && !t.external),
		subtitles: tracks.filter(t => t.type === 'Subtitle'),
		defaultAudio: source.DefaultAudioStreamIndex ?? null,
	}
	if (mode === api.DIRECT && source.SupportsDirectPlay) {
		s.method = 'DirectPlay'
		s.url = api.url(`/Videos/${id}/stream.${(source.Container || 'mp4').split(',')[0]}`, { static: true, mediaSourceId: source.Id, tag: source.ETag })
	} else if (source.TranscodingUrl) {
		s.method = source.SupportsDirectStream ? 'DirectStream' : 'Transcode'
		s.url = api.absolute(source.TranscodingUrl)
	} else throw new Error(t('unsupported'))
	s.direct = s.method === 'DirectPlay'
	return s
}

export class Player {
	/** ambient: mezcla para dejar de fondo; no termina, no pregunta y no toca lo visto ni el avance. */
	constructor(parent, { ids, startMs, ambient, close, changed }) {
		Object.assign(this, { queue: ids, ambient, close, changed })
		this.index = 0
		this.failures = 0
		/** Cortes de red seguidos. */
		this.cuts = 0
		this.item = this.next = this.stream = this.segment = null
		this.segments = []
		this.segmentUntil = 0
		this.audioIndex = null
		this.subtitleIndex = -1
		this.audioLanguage = null
		// Al mezclar de fondo se arranca siempre sin subtítulos
		this.subtitleLanguage = ambient ? null : prefs.subtitleLanguage || null
		this.speed = 1
		this.mbps = prefs.maxMbps
		this.mode = api.DIRECT
		this.turn = 0
		this.scrub = null
		this.cues = []
		/** Corrección de los subtítulos: positivo = más tarde. */
		this.shift = 0
		this.sleepMinutes = 0
		this.sleepAt = 0
		this.volume = 1
		this.tiles = new Map()
		this.zoom = 'contain'
		this.build(parent)
		this.start(ids[0], startMs)
		this.timer = setInterval(() => this.tick(), 250)
	}

	build(parent) {
		this.el = el('player', parent)
		this.spinner = el('spinner', this.el)
		this.controls = el('controls hidden', this.el)
		this.names = el('names', this.controls)
		this.subtitle = el('subtitle', this.names)
		this.title = el('name', this.names)
		const line = this.line = el('timeline f', this.controls)
		const rail = el('rail', line)
		this.bufferBar = el('buffer', rail)
		this.fillBar = el('fill', rail)
		this.knob = el('knob', line)
		this.now = el('clock', line)
		this.left = el('left', line)
		this.preview = el('preview', line)
		this.buttons = el('buttons', this.controls)
		this.skip = this.el.appendChild(pill('', () => this.skipSegment()))
		this.skip.classList.add('skip', 'hidden')
		// Después de los controles: así se dibujan delante del sombreado y style.css los corre según lo que haya a la vista
		this.subs = el('subs', this.el)
		this.subs.style.fontSize = `${Math.round(54 * prefs.subtitleSize)}px`
		line.onpick = e => {
			// Con el puntero se salta al lugar señalado; con las flechas, OK confirma o pausa
			if (e) { const r = line.getBoundingClientRect(); this.seek((e.clientX - r.left) / r.width * this.duration); this.hideLater() }
			else if (this.scrub != null) this.commitScrub()
			else this.toggle()
		}
		this.el.onpick = () => (this.panel ? this.closePanel(true) : this.toggle())
	}

	/** Un elemento de video nuevo por archivo: reutilizarlo deja al reproductor de webOS en un estado incierto. */
	open(url, startMs) {
		this.release()
		const v = this.video = document.createElement('video')
		v.autoplay = true
		v.style.objectFit = this.zoom
		v.volume = this.volume
		this.pending = startMs
		this.tracksApplied = false
		this.seeked = startMs <= 0
		const on = (name, f) => v.addEventListener(name, e => { if (this.video === v) f(e) })
		on('loadedmetadata', () => {
			clearTimeout(this.opening)
			v.playbackRate = this.speed
			if (startMs > 0) v.currentTime = startMs / 1000
			this.pending = null
		})
		on('playing', () => {
			this.failures = this.cuts = 0
			this.spin(false)
			// Algunas teles ignoran la posición pedida antes de empezar
			if (!this.seeked) { this.seeked = true; if (Math.abs(v.currentTime * 1000 - startMs) > 15000) v.currentTime = startMs / 1000 }
			if (this.remuxed === this.item.id) { setNeedsRemux(this.remuxed); this.remuxed = null }
			if (!this.tracksApplied) { this.tracksApplied = true; if (this.applyAudio()) return }
			this.report(this.reporting ? PROGRESS : STARTED)
			this.hideLater()
		})
		on('pause', () => { if (this.reporting && !v.ended) this.report(PROGRESS) })
		on('waiting', () => this.spin(true))
		on('seeking', () => this.spin(true))
		on('seeked', () => { this.spin(false); this.drawSubs() })
		on('timeupdate', () => this.drawSubs())
		on('ended', () => (this.sleepAt === AT_END ? this.sleep() : this.playNext()))
		on('error', () => this.failed(v.error))
		v.src = url
		this.el.insertBefore(v, this.el.firstChild)
		this.play()
		clearTimeout(this.opening)
		// Hay archivos con el índice al final: la tele leería gigas antes de arrancar
		if (this.mode === api.DIRECT) this.opening = setTimeout(() => {
			if (this.video !== v || v.readyState > 0) return
			this.remuxed = this.item.id
			this.restart(api.REMUX)
		}, OPEN_TIMEOUT)
	}

	release() {
		clearTimeout(this.opening)
		const v = this.video
		if (!v) return
		this.video = null
		v.pause()
		v.removeAttribute('src')
		v.load() // sin esto webOS no suelta el decodificador
		v.remove()
	}

	get position() {
		if (this.pending != null) return this.pending
		return this.video ? this.video.currentTime * 1000 : 0
	}
	get duration() {
		const d = this.video && this.video.duration
		return (d && isFinite(d) ? d * 1000 : 0) || (this.item && this.item.runtimeMs) || 0
	}
	get paused() { return !this.video || this.video.paused }

	play() {
		const p = this.video && this.video.play()
		if (p) p.catch(e => { if (e.name === 'NotAllowedError') { this.spin(false); this.show() } })
	}
	seek(ms) {
		const to = Math.max(0, Math.min(this.duration - 1000, ms))
		if (this.pending != null || !this.video) return
		this.video.currentTime = to / 1000
	}
	spin(on) { this.spinner.classList.toggle('show', on) }

	// Carga

	async start(id, startMs, wanted = api.DIRECT) {
		const mode = wanted === api.DIRECT && needsRemux(id) ? api.REMUX : wanted
		const turn = ++this.turn
		clearTimeout(this.retrying)
		this.loading = true
		this.spin(true)
		const fresh = !this.item || this.item.id !== id
		if (fresh) {
			this.next = null
			this.segments = []
			this.segment = null
			this.audioIndex = null
			this.subtitleIndex = -1
			this.shift = 0
			this.clearTiles()
		}
		const bitrate = this.mbps * 1000000
		try {
			const [it, first] = await Promise.all([fresh ? api.item(id) : this.item, resolve(id, startMs, this.audioIndex, this.subtitleIndex, mode, bitrate, fresh ? null : this.stream && this.stream.sourceId)])
			let s = first
			// Lo elegido a mano en el episodio anterior; si no, el audio del archivo y los subtítulos de Ajustes
			if (fresh && turn === this.turn) {
				const audio = inLanguage(s.audio, this.audioLanguage)
				if (audio) this.audioIndex = audio.index
				const sub = inLanguage(s.subtitles, this.subtitleLanguage)
				if (sub) this.subtitleIndex = sub.index
				if ((sub && sub.delivery !== 'External') || (audio && !s.direct && audio.index !== s.defaultAudio)) s = await resolve(id, startMs, this.audioIndex, this.subtitleIndex, mode, bitrate, s.sourceId)
			}
			if (turn !== this.turn) return
			this.item = it
			this.stream = s
			this.mode = mode
			this.loading = false
			console.info(`${it.name}: ${s.method} ${s.direct ? '' : s.reasons}${this.ambient ? ` (mezcla ${this.index + 1}/${this.queue.length})` : ''}`)
			this.title.textContent = it.name
			this.subtitle.textContent = it.isEpisode ? [it.seriesName, it.episodeCode].filter(Boolean).join('  ·  ') : it.year || ''
			this.updateButtons()
			this.open(s.url, startMs)
			this.loadSubtitle()
			if (fresh && !this.ambient) this.extras(it, turn)
		} catch (e) {
			if (turn !== this.turn) return
			console.error('No se pudo abrir', e)
			this.loading = false
			// fetch avisa así que no hubo conexión; un error del servidor trae su código
			if (!fresh && !e.code && e instanceof TypeError && this.waitNetwork(() => this.start(id, startMs, mode))) return
			this.fail(e.message)
		}
	}

	extras(it) {
		const still = () => this.item === it && !this.dead
		api.segments(it.id).then(s => { if (still()) this.segments = s }, () => {})
		const following = this.queue[this.index + 1]
		const next = following ? api.item(following) : it.isEpisode && this.queue.length === 1 ? api.episodeAfter(it) : Promise.resolve(null)
		next.then(n => { if (still()) { this.next = n; this.updateButtons() } }, () => {})
	}

	/** Si falla, se le pide al servidor primero que lo reempaquete y después que lo recodifique. */
	failed(error) {
		console.error('Error de reproducción', error && error.code, error && error.message)
		if (error && error.code === NETWORK) { if (!this.waitNetwork(() => this.restart())) this.fail(t('no_connection')); return }
		if (this.mode < api.TRANSCODE) this.restart(this.mode + 1)
		else this.fail(t('unsupported'))
	}

	/** Un corte de red no es un problema del video: se espera y se pide otra vez igual, sin cargar al servidor con una conversión. */
	waitNetwork(again) {
		if (++this.cuts > 5) return false
		console.info(`Sin red, intento ${this.cuts}`)
		this.pending = this.position // al soltar el video se perdería dónde iba
		this.spin(true)
		this.retrying = setTimeout(again, 3000)
		return true
	}

	fail(why) {
		// De fondo, un archivo roto se saltea; si fallan varios seguidos el problema es otro
		if (this.ambient && ++this.failures < 3) return this.playNext()
		toast(why ? t('play_failed_why', why) : t('play_failed'))
		this.close()
	}

	restart(mode = this.mode) {
		const at = this.position
		this.report(STOPPED)
		this.release()
		this.pending = at
		this.start(this.item.id, at, mode)
	}

	playNext() {
		if (this.ambient && this.index + 1 >= this.queue.length) {
			this.queue = reshuffle(this.queue, this.queue[this.queue.length - 1])
			this.index = -1
		}
		const id = this.queue[this.index + 1] || (this.next && this.next.id)
		if (!id) return this.close()
		this.report(STOPPED)
		if (this.index + 1 < this.queue.length) this.index++
		else { this.queue = [id]; this.index = 0 }
		this.segment = null
		this.skip.classList.add('hidden')
		this.setCues([])
		this.release()
		this.item = null
		this.start(id, 0)
	}

	// Pistas

	/** Devuelve true si hubo que volver a pedir el video. */
	applyAudio() {
		const s = this.stream
		const index = this.audioIndex ?? s.defaultAudio
		if (!s.direct || index == null || s.audio.length < 2) return false
		const n = s.audio.findIndex(t => t.index === index)
		const tracks = this.video.audioTracks
		if (n < 0) return false
		if (tracks && tracks.length === s.audio.length) {
			const k = tvOrder(s.audio, tracks).indexOf(s.audio[n])
			// Primero se enciende la nueva, para no quedar un instante sin ninguna
			if (!tracks[k].enabled) tracks[k].enabled = true
			for (let i = 0; i < tracks.length; i++) if (i !== k && tracks[i].enabled) tracks[i].enabled = false
			return false
		}
		if (n === Math.max(0, s.audio.findIndex(t => t.main))) return false
		// La tele no deja elegir: se pide el video con esa pista
		this.audioIndex = index
		this.restart(api.REMUX)
		return true
	}

	setCues(cues) { this.cues = cues; this.shownCue = ''; this.subs.innerHTML = '' }

	async loadSubtitle() {
		const s = this.stream
		const track = s.subtitles.find(x => x.index === this.subtitleIndex)
		this.setCues([])
		if (!track || track.delivery !== 'External' || !track.deliveryUrl) return
		try {
			const text = await (await api.request('GET', api.absolute(track.deliveryUrl), { timeout: 120000 })).text()
			if (this.stream !== s || this.subtitleIndex !== track.index) return
			this.setCues(/^\s*\[script info\]/i.test(text.replace(/^\uFEFF/, '')) ? parseAss(text) : parseVtt(text))
			this.drawSubs()
		} catch (e) { if (this.stream === s && !this.dead) toast(t('subtitle_unavailable')) }
	}

	drawSubs() {
		if (!this.cues.length) return
		const now = this.position - this.shift
		const html = this.cues.filter(c => c.start <= now && now < c.end).map(c => `<p class="${c.top ? 'top' : ''}">${c.html}</p>`).join('')
		if (html !== this.shownCue) { this.shownCue = html; this.subs.innerHTML = html }
	}

	// Avance

	report(event) {
		const s = this.stream
		if (!s) return
		// Si no llegó a empezar no hay un final para informar, pero la conversión ya está en marcha
		const silent = this.ambient || (event === STOPPED && !this.reporting)
		this.reporting = event !== STOPPED
		this.lastReport = Date.now()
		if (silent) {
			if (!s.direct) event === STOPPED ? api.stopEncoding(s.session) : api.keepEncoding(s.session)
			return
		}
		const sent = api.report(event, {
			ItemId: s.itemId, MediaSourceId: s.sourceId, PlaySessionId: s.session,
			PositionTicks: Math.round(this.position * TICKS_PER_MS),
			IsPaused: this.paused, CanSeek: true, PlayMethod: s.method,
			SubtitleStreamIndex: this.subtitleIndex, AudioStreamIndex: this.audioIndex ?? s.defaultAudio ?? undefined,
		})
		if (event === STOPPED) sent.then(this.changed)
	}

	tick() {
		this.checkSleep()
		if (!this.item || this.dead) return
		const at = this.position
		const now = Date.now()
		this.drawSubs()
		const s = this.segments.find(x => SKIPPABLE.includes(x.type) && at >= x.startMs && at < x.endMs - 1000) || null
		if (s !== this.segment && !this.loading && this.pending == null) {
			this.segment = s
			const auto = s && AUTO.includes(s.type)
			if (auto && prefs.intros === 'auto') return this.seek(s.endMs)
			this.segmentUntil = !s || (auto && prefs.intros === 'off') ? 0 : now + 8000
			if (s) this.skip.textContent = s.type === 'Outro' ? (this.next ? t('next_episode') : t('skip_credits'))
				: t({ Recap: 'skip_recap', Commercial: 'skip_ads', Preview: 'skip_preview' }[s.type] || 'skip_intro')
		}
		const show = !!this.segment && now < this.segmentUntil && !this.visible && !this.panel
		if (show === this.skip.classList.contains('hidden')) {
			this.skip.classList.toggle('hidden', !show)
			if (show) focus(this.skip)
		}
		// También en pausa: si no, el servidor corta la conversión al minuto y da por terminada la reproducción a los cinco
		if (this.reporting && now - this.lastReport > (this.paused ? 15000 : 5000)) this.report(PROGRESS)
		if (this.visible) this.drawLine()
	}

	// Temporizador

	checkSleep() {
		if (this.sleepAt <= 0) return
		const left = this.sleepAt - performance.now()
		if (left <= 0) return this.sleep()
		if (left < 60000 && !this.warned) {
			this.warned = true
			toast(t('sleep_soon'))
		}
		// El último tramo baja el volumen de a poco para no despertar a nadie con el corte
		this.setVolume(Math.min(1, left / 20000))
	}

	setVolume(v) {
		if (v === this.volume) return
		this.volume = v
		if (this.video) this.video.volume = v
	}

	/** webOS no deja que una app apague la tele: se frena el video y se sale. */
	sleep() {
		this.sleepAt = 0
		this.close()
	}

	pickSleep() {
		this.openPanel(t('sleep_timer'), [[0, t('off')], [AT_END, t('sleep_at_end')], ...[30, 60, 90].map(m => [m, t('sleep_minutes', m)])].map(([m, label]) => ({
			label, selected: m === this.sleepMinutes, action: () => {
				this.sleepMinutes = m
				this.sleepAt = m > 0 ? performance.now() + m * 60000 : m
				this.warned = false
				this.setVolume(1)
				this.updateButtons()
				if (m) toast(t('sleep_tv_on'))
			},
		})))
	}

	skipSegment() {
		const s = this.segment
		if (!s) return
		this.skip.classList.add('hidden')
		this.segmentUntil = 0
		if (s.type === 'Outro' && this.next) this.playNext()
		else this.seek(s.endMs)
	}

	// Controles

	get visible() { return !this.controls.classList.contains('hidden') }

	drawLine() {
		const total = this.duration
		if (total <= 0) return
		const at = this.scrub ?? this.position
		const w = 1920 - 192
		const x = Math.max(0, Math.min(1, at / total)) * w
		const b = this.video && this.video.buffered
		let end = 0
		for (let i = 0; b && i < b.length; i++) if (b.start(i) * 1000 <= at + 1000) end = Math.max(end, b.end(i) * 1000)
		this.fillBar.style.transform = `scaleX(${x / w})`
		this.bufferBar.style.transform = `scaleX(${Math.min(1, end / total)})`
		this.knob.style.transform = `translateX(${x}px)`
		this.now.textContent = clock(at)
		this.left.textContent = `-${clock(total - at)}`
		this.now.classList.toggle('paused', this.paused)
		this.now.style.transform = `translateX(${Math.max(0, Math.min(w - 330, x - 40))}px)`
		this.preview.style.transform = `translateX(${Math.max(0, Math.min(w - 416, x - 208))}px)`
	}

	show() {
		if (!this.visible) {
			this.controls.classList.remove('hidden')
			appear(this.controls)
			this.skip.classList.add('hidden')
			focus(this.line)
		}
		this.drawLine()
		this.hideLater()
	}

	hide() {
		clearTimeout(this.hiding)
		this.controls.classList.add('hidden')
		this.setScrubbing(false)
	}

	hideLater() {
		clearTimeout(this.hiding)
		this.hiding = setTimeout(() => { if (!this.paused && this.scrub == null && !this.panel) this.hide() }, 4000)
	}

	toggle() {
		if (this.paused) this.play()
		else this.video.pause()
		this.show()
	}

	/** Acumula los toques y busca una sola vez al soltar; mantener apretado acelera. */
	scrubBy(ms, repeats) {
		const total = this.duration
		if (total <= 0 || this.pending != null) return
		this.show()
		focus(this.line)
		this.scrub = Math.max(0, Math.min(total - 1000, (this.scrub ?? this.position) + ms * (repeats > 30 ? 4 : repeats > 12 ? 2 : 1)))
		this.setScrubbing(true)
		this.drawLine()
		this.loadPreview(this.scrub)
		clearTimeout(this.commit)
		this.commit = setTimeout(() => this.commitScrub(), 600)
	}

	commitScrub() {
		clearTimeout(this.commit)
		if (this.scrub != null) this.seek(this.scrub)
		this.scrub = null
		this.setScrubbing(false)
		this.hideLater()
	}

	cancelScrub() {
		clearTimeout(this.commit)
		this.scrub = null
		this.setScrubbing(false)
		this.drawLine()
		this.hideLater()
	}

	setScrubbing(on) {
		this.controls.classList.toggle('scrubbing', on)
		if (!on) { this.wanted = -1; this.controls.classList.remove('previewing') }
	}

	clearTiles() {
		for (const u of this.tiles.values()) URL.revokeObjectURL(u)
		this.tiles.clear()
	}

	async loadPreview(ms) {
		const it = this.item
		const t = it && it.trickplay
		if (!t) return
		const n = Math.floor(ms / t.intervalMs)
		if (n === this.wanted) return
		this.wanted = n
		const per = t.cols * t.rows
		const tile = Math.floor(n / per)
		if (!this.tiles.has(tile)) {
			try {
				const blob = await api.trickplayTile(it.id, t, tile)
				if (this.item !== it || this.dead) return
				if (!this.tiles.has(tile)) this.tiles.set(tile, URL.createObjectURL(blob))
				if (this.tiles.size > 4) { const old = this.tiles.keys().next().value; URL.revokeObjectURL(this.tiles.get(old)); this.tiles.delete(old) }
			} catch (e) { return }
			if (n !== this.wanted) return
		}
		const scale = 416 / t.width
		const p = this.preview.style
		p.height = `${Math.round(t.height * scale)}px`
		p.backgroundImage = `url(${this.tiles.get(tile)})`
		p.backgroundSize = `${t.cols * 416}px auto`
		p.backgroundPosition = `${-(n % per % t.cols) * 416}px ${-Math.floor(n % per / t.cols) * t.height * scale}px`
		this.controls.classList.add('previewing')
	}

	updateButtons() {
		const s = this.stream
		const had = hasFocus(this.buttons)
		this.buttons.textContent = ''
		const add = (text, action) => { this.buttons.appendChild(pill(text, action)).classList.add('small') }
		if (s && s.subtitles.length) add(t('subtitles'), () => this.pickSubtitle())
		if (s && s.audio.length > 1) add(t('audio'), () => this.pickAudio())
		if (this.item && this.item.chapters.length > 1) add(t('chapters'), () => this.pickChapter())
		if (this.ambient || this.sleepMinutes) add(`${this.sleepMinutes ? '✓  ' : ''}${t('sleep_timer')}`, () => this.pickSleep())
		if (this.ambient) add(t('next'), () => this.playNext())
		else if (this.next) add(this.next.isEpisode ? t('next_episode') : t('next'), () => this.playNext())
		const more = this.buttons.appendChild(pill('', () => this.more()))
		more.classList.add('small', 'more')
		more.setAttribute('role', 'button')
		more.setAttribute('aria-label', t('more_options'))
		if (had) focus(this.line)
	}

	openPanel(title, options) {
		clearTimeout(this.hiding)
		this.closePanel()
		this.controls.classList.add('hidden')
		this.el.classList.add('choosing')
		this.panel = new Panel(this.el, title, options, () => { this.closePanel(); this.hide() })
	}

	closePanel(back) {
		if (!this.panel) return
		this.panel.remove()
		this.el.classList.remove('choosing')
		this.panel = null
		if (back) this.show()
	}

	pickSubtitle() {
		this.openPanel(t('subtitles'), [{ label: t('off'), selected: this.subtitleIndex < 0, action: () => this.setSubtitle(null) },
			...this.stream.subtitles.map(t => ({ label: t.title, selected: t.index === this.subtitleIndex, action: () => this.setSubtitle(t) }))])
	}

	setSubtitle(t) {
		const old = this.stream.subtitles.find(x => x.index === this.subtitleIndex)
		const burned = x => x && x.delivery !== 'External'
		if ((t ? t.index : -1) === this.subtitleIndex) return
		this.subtitleIndex = t ? t.index : -1
		this.subtitleLanguage = t && spokenLanguage(t.language, t.title)
		// Los de imagen los incrusta el servidor: ponerlos o sacarlos cambia el video
		if (burned(old) || burned(t)) this.restart(burned(t) ? this.mode : api.DIRECT)
		else this.loadSubtitle()
	}

	pickAudio() {
		const now = this.audioIndex ?? this.stream.defaultAudio
		this.openPanel(t('audio'), this.stream.audio.map(t => ({ label: t.title, selected: t.index === now, action: () => {
			this.audioIndex = t.index
			this.audioLanguage = spokenLanguage(t.language, t.title)
			if (t.index === now) return
			if (this.stream.direct) this.applyAudio()
			else this.restart()
		} })))
	}

	pickChapter() {
		const all = this.item.chapters
		const at = this.position
		const now = all.filter(c => c.startMs <= at).length - 1
		this.openPanel(t('chapters'), all.map((c, i) => ({ label: `${clock(c.startMs)}   ${c.name}`, selected: i === now, action: () => this.seek(c.startMs) })))
	}

	more() {
		const plain = (label, action) => ({ label, plain: true, action })
		this.openPanel(t('more_options'), [
			plain(t('from_start'), () => this.seek(0)),
			plain(t('sleep_timer'), () => this.pickSleep()),
			// Los que vienen incrustados en la imagen no se pueden correr
			...(this.stream && this.stream.subtitles.some(t => t.index === this.subtitleIndex && t.delivery === 'External') ? [plain(t('sync_subtitles'), () => this.syncSubtitles())] : []),
			plain(t('speed'), () => this.openPanel(t('speed'), [.5, .75, 1, 1.25, 1.5, 2].map(v => ({
				label: v === 1 ? t('speed_normal') : `${decimal(v)}×`, selected: v === this.speed,
				action: () => { this.speed = v; if (this.video) this.video.playbackRate = v },
			})))),
			plain(t('quality'), () => this.openPanel([t('quality'), this.stream && t({ DirectPlay: 'play_original', DirectStream: 'play_repackaged', Transcode: 'play_converted' }[this.stream.method])].filter(Boolean).join('  ·  '), qualities().map(([label, v]) => ({
				label, selected: v === this.mbps, action: () => { if (v !== this.mbps) { this.mbps = v; this.restart(api.DIRECT) } },
			})))),
			plain(t('picture'), () => this.openPanel(t('picture'), [[t('zoom_original'), 'contain'], [t('zoom_crop'), 'cover'], [t('zoom_stretch'), 'fill']].map(([label, v]) => ({
				label, selected: v === this.zoom, action: () => { this.zoom = v; if (this.video) this.video.style.objectFit = v },
			})))),
		])
	}

	/** Queda abierto para corregir de a poco mirando el resultado. */
	syncSubtitles(at = 0) {
		const to = (label, shift, i) => ({ label, plain: true, focused: i === at, action: () => {
			this.shift = shift
			this.drawSubs() // en pausa nadie más las redibuja
			this.syncSubtitles(i)
		} })
		const steps = [[t('sync_earlier_half'), -500], [t('sync_later_half'), 500], [t('sync_earlier_tenth'), -100], [t('sync_later_tenth'), 100]]
		this.openPanel(t('sync_title', shiftLabel(this.shift)), [...steps.map(([label, d], i) => to(label, this.shift + d, i)), to(t('sync_reset'), 0, 4)])
	}

	/** Mover el puntero muestra los controles; mover el foco con él lo hace el código general. */
	pointed() { if (!this.panel) this.show() }

	wheel(d) { if (this.panel) this.panel.wheel(d) }

	key(k, repeats) {
		if (this.panel) return k === 'back' ? this.closePanel(true) : this.panel.key(k, repeats)
		const { visible } = this
		const onLine = !visible || focused() === this.line
		const media = {
			playpause: () => this.toggle(),
			play: () => { this.play() },
			pause: () => { if (this.video) this.video.pause(); this.show() },
			rewind: () => this.scrubBy(-prefs.back * 1000, repeats),
			forward: () => this.scrubBy(prefs.forward * 1000, repeats),
			next: () => { if (this.ambient || this.next) this.playNext() },
			previous: () => this.seek(0),
			stop: () => this.close(),
		}
		if (media[k]) {
			if (!repeats || k === 'rewind' || k === 'forward') media[k]()
		} else if (k === 'left' || k === 'right') {
			const d = k === 'left' ? -1 : 1
			if (onLine) this.scrubBy(d * (d < 0 ? prefs.back : prefs.forward) * 1000, repeats)
			else { step(this.buttons, d); this.hideLater() }
		} else if (k === 'down') {
			if (visible) { if (onLine) focus(this.buttons.children[0]); this.hideLater() } else this.show()
		} else if (k === 'up') { this.show(); focus(this.line) }
		else if (k === 'back') {
			if (this.scrub != null) this.cancelScrub()
			else if (visible) this.hide()
			else this.close()
		} else if (k === 'ok' && !repeats) {
			if (!visible && !this.skip.classList.contains('hidden')) this.skipSegment()
			else if (visible && !onLine) { const f = focused(); this.hideLater(); if (f && f.onpick) f.onpick() }
			else if (this.scrub != null) this.commitScrub()
			else this.toggle()
		}
	}

	destroy() {
		if (this.dead) return
		this.report(STOPPED)
		this.dead = true
		this.turn++
		clearInterval(this.timer)
		for (const t of [this.hiding, this.commit, this.opening, this.retrying]) clearTimeout(t)
		this.release()
		this.clearTiles()
		this.el.remove()
	}
}
