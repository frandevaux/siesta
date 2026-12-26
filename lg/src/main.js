import * as api from './api.js'
import { Backdrop } from './backdrop.js'
import { el, focus, focused, hasFocus, Panel, step, toast } from './dom.js'
import { GridPage } from './grid.js'
import { Login } from './login.js'
import { reshuffle, VIDEOS } from './models.js'
import { DetailPage, HomePage, SearchPage } from './pages.js'
import { Player } from './player.js'
import { addMix, session } from './prefs.js'
import { SettingsPage } from './settings.js'
import { language, t } from './texts.js'
import { detect, leaveApp, tv } from './tv.js'

/** Pestañas, con lo que abre cada una. La de videos existe solo si el servidor tiene una biblioteca de ese tipo. */
const TABS = {
	'tab_home': () => host.home,
	'movies': () => new GridPage(host, { types: 'Movie' }),
	'shows': () => new GridPage(host, { types: 'Series' }),
	'videos': () => new GridPage(host, host.videos),
	'collections': () => new GridPage(host, { types: 'BoxSet' }),
	'tab_search': () => new SearchPage(host),
	'tab_settings': () => new SettingsPage(host),
}

document.documentElement.lang = language
const root = document.getElementById('root')

/** Pestañas en píldora. Al pasar por una se abre, sin tener que apretar OK. */
class Nav {
	constructor() {
		this.el = el('nav')
		this.selected = 0
		this.tabs = Object.keys(TABS).filter(n => n !== 'videos')
		for (const name of this.tabs) this.add(name, t(name))
		this.paint()
	}
	add(name, text, before = null) {
		const tab = this.el.insertBefore(el('tab f', null, text), before)
		tab.onpick = () => { this.select(this.tabs.indexOf(name)); this.flush(); host.top.focusContent() }
		tab.onpoint = () => focus(tab) // señalar no abre: hay que hacer clic
	}
	/** Pone, renombra o saca la pestaña de videos, sin cambiar la que está abierta ni el foco. */
	setVideos(name) {
		const { tabs } = this
		const now = tabs[this.selected]
		const at = tabs.indexOf('videos')
		if (name && at >= 0) { this.el.children[at].textContent = name; return }
		if (!name && at < 0) return
		if (name) {
			const i = tabs.indexOf('collections')
			this.add('videos', name, this.el.children[i])
			tabs.splice(i, 0, 'videos')
		} else {
			this.el.children[at].remove()
			tabs.splice(at, 1)
		}
		this.selected = Math.max(0, tabs.indexOf(now))
		this.paint()
		if (now === 'videos') host.showTab(tabs[0])
	}
	paint() { [...this.el.children].forEach((t, i) => t.classList.toggle('now', i === this.selected)) }
	select(i) {
		this.selected = i
		focus(this.el.children[i])
		this.paint()
		// Pasar rápido por varias no carga las del medio
		clearTimeout(this.timer)
		this.timer = setTimeout(() => this.flush(), 180)
	}
	/** Abre ya mismo la pestaña elegida, si estaba esperando. */
	flush() { if (this.timer) { clearTimeout(this.timer); this.timer = 0; host.showTab(this.tabs[this.selected]) } }
	focus() { focus(this.el.children[this.selected]) }
	key(k) {
		if (k === 'down') { this.flush(); host.top.focusContent() }
		else if (k !== 'up') { const n = this.selected + (k === 'left' ? -1 : 1); if (this.tabs[n]) this.select(n) }
	}
	reset() { clearTimeout(this.timer); this.timer = 0; this.selected = 0; this.paint() }
}

const host = {
	backdrop: new Backdrop(root),
	pages: [],
	/** Última vez que se tocó el control o se movió el puntero. */
	touched: 0,
	get top() { return this.pages[this.pages.length - 1] },
	/** Hay algo delante de las pantallas. */
	get covered() { return !!(this.player || this.panel) },
	get all() { return [...new Set([this.home, ...this.pages].filter(Boolean))] },

	begin() {
		this.nav = new Nav()
		root.appendChild(this.nav.el)
		if (session.loggedIn) this.push(this.home = new HomePage(this))
		else this.showLogin()
	},

	showLogin() { this.nav.el.style.display = 'none'; root.appendChild((this.login = new Login(this)).el) },
	loggedIn() {
		this.login.remove()
		this.login = null
		this.push(this.home = new HomePage(this))
	},
	sessionExpired() {
		if (this.login) return
		if (this.player) this.closePlayer()
		session.logout()
		this.mark = null
		api.forgetHome()
		for (const p of this.all) { p.destroy(); p.el.remove() }
		this.home = null
		this.pages = []
		this.nav.reset()
		this.showVideos(null)
		this.backdrop.show(null, false)
		this.showLogin()
	},

	push(page) {
		if (this.top) { this.top.leave() }
		root.insertBefore(page.el, this.nav.el)
		this.pages.push(page)
		this.nav.el.style.display = this.pages.length === 1 ? '' : 'none'
		page.enter(this.pages.length > 1, true)
	},
	pop() {
		const page = this.pages.pop()
		page.leave()
		page.destroy()
		page.el.remove()
		this.nav.el.style.display = this.pages.length === 1 ? '' : 'none'
		this.top.enter(true, true)
	},
	showVideos(library) { this.videos = library; this.nav.setVideos(library && library.name) },
	showTab(name) {
		if (this.pages.length !== 1) return
		const old = this.pages[0]
		// Inicio queda armado para volver al instante; las grillas se liberan
		const page = TABS[name]()
		if (page === old) return
		old.leave()
		if (old !== this.home) { old.destroy(); old.el.remove() }
		if (!page.el.parentNode) root.insertBefore(page.el, this.nav.el)
		this.pages[0] = page
		page.enter(true, false)
	},
	focusNav() { if (this.pages.length === 1) this.nav.focus() },
	/** Las pestañas solo existen en las pantallas de primer nivel y se van al bajar. */
	scrolled(page, y) { if (this.pages.length === 1 && this.top === page) this.nav.el.classList.toggle('away', y > 48) },

	open(item) { this.push(new DetailPage(this, item)) },

	/** Mezcla esos títulos; mix es la biblioteca o colección que queda a mano en Inicio. */
	shuffle(items, mix) { return this.start(async () => items, { shuffle: true, mix }) },

	play(item, { fromStart, shuffle } = {}) {
		return this.start(async () => {
			if (item.type === 'Series') return shuffle ? api.shufflable(item.id) : [(await api.nextUp(item.id)) || (await api.episodes(item.id))[0]].filter(Boolean)
			if (item.type === 'BoxSet' || item.type === 'Season') return api.playable(item.id)
			if (item.type === 'CollectionFolder') return api.library({ types: VIDEOS, parent: item.id })
			return [item]
		}, { fromStart, shuffle, mix: item.id })
	},

	async start(titles, { fromStart, shuffle, mix }) {
		if (this.starting) return
		this.starting = true
		try {
			let queue = await titles()
			if (shuffle) queue = reshuffle(queue)
			if (!queue.length) return toast(t('nothing_to_play'))
			if (this.player || this.login || document.hidden) return
			this.before = focused()
			root.classList.add('playing')
			this.player = new Player(document.body, {
				ids: queue.map(i => i.id), ambient: !!shuffle,
				startMs: fromStart || shuffle || queue.length > 1 ? 0 : queue[0].positionMs,
				close: () => this.closePlayer(), changed: () => this.changed(),
			})
			if (shuffle && mix) { addMix(mix); this.changed() }
		} catch (e) { toast(t('play_failed_why', e.message)) } finally { this.starting = false }
	},
	closePlayer() {
		const p = this.player
		if (!p) return
		this.player = null
		p.destroy()
		root.classList.remove('playing')
		if (this.before && this.before.isConnected) focus(this.before)
		else if (this.top) this.top.focusContent()
	},
	/** Cambió algo del usuario (avance, visto): se refrescan las pantallas. */
	changed() { if (session.loggedIn) for (const p of this.all) p.refresh() },

	/** Si en el servidor se agregó o se sacó algo, se refrescan las pantallas. */
	async checkLibrary() {
		if (document.hidden || this.covered || !session.loggedIn) return
		const { token } = session
		const now = await api.libraryMark()
		if (session.token !== token) return
		const before = this.mark
		this.mark = now
		if (before && before !== now) this.changed()
	},
	/** Pedido a mano, desde Ajustes. */
	async refreshAll() {
		try {
			this.mark = await api.libraryMark()
			this.changed()
			toast(t('refreshed'))
		} catch (e) { toast(t('no_connection')) }
	},

	choose(title, options) {
		this.closePanel()
		this.beforePanel = focused()
		this.scrim = el('scrim', root)
		this.scrim.onclick = e => { if (e.target === this.scrim) this.closePanel() }
		this.panel = new Panel(this.scrim, title, options, () => this.closePanel())
	},
	closePanel() {
		if (!this.panel) return
		this.panel = null
		this.scrim.remove()
		if (this.beforePanel && this.beforePanel.isConnected) focus(this.beforePanel)
		else if (this.top) this.top.focusContent()
	},

	back() {
		if (this.player) return this.player.key('back', 0)
		if (this.panel) return this.closePanel()
		if (this.login && this.login.back()) return
		if (this.login || !this.top) return leaveApp()
		if (this.pages.length > 1) return this.pop()
		const onNav = hasFocus(this.nav.el)
		if (!onNav && this.top.toTop()) return
		if (this.nav.selected === 0) return leaveApp()
		if (onNav) { this.nav.select(0); this.nav.flush() } else this.nav.focus()
	},

	key(k, repeats) {
		if (this.player) return this.player.key(k, repeats)
		if (!['up', 'down', 'left', 'right'].includes(k)) return
		if (this.panel) return this.panel.key(k)
		if (this.login) return this.login.key(k)
		if (!this.top) return
		if (hasFocus(this.nav.el)) return this.nav.key(k)
		if (!focused() && this.top.focusContent()) return
		this.top.key(k)
	},
}

// Control remoto. Los códigos por encima de 400 son los de LG.
const KEYS = {
	37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 461: 'back', 27: 'back',
	415: 'play', 19: 'pause', 10252: 'playpause', 179: 'playpause', 32: 'playpause', 413: 'stop', 412: 'rewind', 417: 'forward', 176: 'next', 177: 'previous',
}
let repeats = 0
let hold = 0

function press() {
	const f = focused()
	if (!f) return host.top && host.top.focusContent()
	if (!f.onhold) return f.onpick && f.onpick()
	// Con acción de sostener, el toque corto se resuelve al soltar
	hold = setTimeout(() => { hold = 0; f.onhold() }, 600)
}
function releaseKey() {
	if (!hold) return
	clearTimeout(hold)
	hold = 0
	const f = focused()
	if (f && f.onpick) f.onpick()
}

addEventListener('keydown', e => {
	host.touched = performance.now()
	const k = KEYS[e.keyCode]
	const input = document.activeElement
	if (input && input.tagName === 'INPUT') {
		// Escribiendo, el campo maneja casi todo
		if (k === 'ok') { e.preventDefault(); if (!e.repeat && input.onsubmit) input.onsubmit() }
		else if (k === 'back') { e.preventDefault(); input.blur() }
		else if (k === 'up' || k === 'down') { e.preventDefault(); input.blur(); host.key(k, 0) }
		return
	}
	if (!k) return
	e.preventDefault()
	document.body.classList.remove('pointer')
	repeats = e.repeat ? repeats + 1 : 0
	if (k === 'back') { if (!e.repeat) host.back() }
	else if (k === 'ok' && !host.player) { if (!e.repeat) press() }
	else host.key(k, repeats)
})
addEventListener('keyup', e => { if (KEYS[e.keyCode] === 'ok') releaseKey() })

// Puntero del Magic Remote
let px = -1, py = -1
addEventListener('mousemove', e => {
	// Al desplazarse el contenido el navegador inventa movimientos en el mismo lugar: no cuentan
	if (e.clientX === px && e.clientY === py) return
	host.touched = performance.now()
	px = e.clientX
	py = e.clientY
	document.body.classList.add('pointer')
	if (host.player) host.player.pointed()
	const f = e.target.closest && e.target.closest('.f')
	if (f && f !== focused()) f.onpoint ? f.onpoint() : focus(f)
})
addEventListener('click', e => {
	host.touched = performance.now()
	if (e.target.tagName === 'INPUT') return
	const f = e.target.closest && e.target.closest('.f')
	if (f) { f.onpoint ? f.onpoint() : focus(f); if (f.onpick) f.onpick(f.classList.contains('timeline') ? e : undefined) }
	else if (host.player && !e.target.closest('.controls,.panel')) host.player.el.onpick()
})
let wheeled = 0
addEventListener('wheel', e => {
	host.touched = performance.now()
	const now = Date.now()
	if (!e.deltaY || now - wheeled < 220) return
	wheeled = now
	const d = e.deltaY > 0 ? 1 : -1
	const target = host.player || host.panel || (!host.login && host.top)
	if (target) target.wheel(d)
}, { passive: true })

// Al pasar a otra app o apagar la tele se libera el video y queda guardado el avance
const RENEW = 15 * 60000
let hiddenAt = 0
document.addEventListener('visibilitychange', () => {
	if (document.hidden) { hiddenAt = Date.now(); host.closePlayer(); return }
	if (hiddenAt && Date.now() - hiddenAt >= RENEW && host.home) host.home.renew()
	host.changed()
})

detect()
if (!tv.onTv) window.host = host // para las pruebas en el navegador
host.begin()
const check = () => host.checkLibrary().catch(() => {})
check()
setInterval(check, 60000)
// Con la tipografía cargada los botones cambian de ancho
document.fonts.ready.then(() => { for (const p of host.all) if (p.header && p.header.align) p.header.align(); else if (p.scrollTo) p.scrollTo(p.y) })
