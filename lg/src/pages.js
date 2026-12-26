import * as api from './api.js'
import { el, focus, focused, iconPill, pill, toast } from './dom.js'
import { moreFeatured, openBatch, prepareBatch, remember, spent } from './featured.js'
import { runtime, startOf } from './models.js'
import { removeMix } from './prefs.js'
import { Hero, Page } from './page.js'
import { t } from './texts.js'

const AUTO = 10000
/** Con cuántos títulos por delante el carrusel pide más. */
const AHEAD = 5
/** Alto del encabezado de Inicio según la primera fila, que entra completa debajo. Los pósters no llevan texto a la vista. */
const HEIGHTS = { landscape: 1052 - 386, poster: 600 }

export class HomePage extends Page {
	constructor(host) {
		super(host, new Hero({
			pick: () => { const it = this.chosen(); if (it) host.open(it) },
			point: () => { this.point(-1); this.header.focus() },
			turn: d => this.onEdge(d),
		}))
		this.turned = 0
		/** Título que estaba antes de un cambio automático, y cuándo cambió. */
		this.before = null
		this.auto = setInterval(() => this.advance(), 500)
		this.featured = []
		this.index = 0
		this.home = api.cachedHome()
		if (this.home && this.openFeatured()) { this.show(this.home); this.prepare() }
		this.refresh()
	}

	/** Pone la tanda guardada en el carrusel; false si no hay. */
	openFeatured() {
		const items = openBatch(this.home.upNext, (this.featured[this.index] || {}).id)
		if (!items) return false
		this.featured = items
		this.index = 0
		this.complete = false
		this.extending = null
		this.before = null
		this.turned = performance.now()
		return this.opened = true
	}

	/** Deja lista la tanda de la próxima apertura. */
	prepare() { return prepareBatch(this.home.upNext).catch(e => console.warn('No se pudieron pedir los destacados', e)) }

	/** Cerca del final suma más títulos; cuando no quedan, el carrusel da la vuelta. */
	async extend() {
		const list = this.featured
		if (!this.opened || this.complete || this.extending === list || this.index < list.length - AHEAD) return
		this.extending = list
		try {
			// Primero se reserva la próxima apertura, para no gastarla acá
			if (spent()) await this.prepare()
			if (this.dead || this.featured !== list) return
			const more = await moreFeatured(this.home.upNext, list.map(i => i.id))
			// Si mientras tanto se renovó la tanda, esto ya no va
			if (this.dead || this.featured !== list || !more) return
			this.complete = !more.length
			list.push(...more)
			this.sync()
			this.header.setDots(list.length, this.index)
		} catch (e) {
			console.warn('No se pudieron sumar destacados', e)
		} finally {
			if (this.extending === list) this.extending = null
		}
	}

	/** Carrusel nuevo, al volver a la app después de un rato. */
	async renew() {
		if (!this.home || !this.opened) return
		if (spent()) await this.prepare()
		if (this.dead || spent() || !this.openFeatured()) return
		this.sync()
		this.turn(0)
		this.prepare()
	}

	async refresh() {
		if (this.busy) { this.again = true; return }
		this.busy = true
		try {
			const home = await api.refreshHome()
			if (this.dead) return
			if (home) this.home = home
			if (this.opened) { if (home) this.show(home); return }
			// Primera vez: filas y carrusel aparecen juntos
			await this.prepare()
			if (this.dead) return
			const ready = this.openFeatured()
			this.show(this.home)
			if (ready) this.prepare()
		} catch (e) {
			if (this.dead) return
			if (this.home && !this.rows.length) this.show(this.home)
			if (e.code === 401) this.host.sessionExpired()
			else toast(t('no_connection'))
		} finally {
			this.busy = false
			if (this.again && !this.dead) { this.again = false; this.refresh() }
		}
	}

	show(home) {
		this.host.showVideos(home.videos)
		this.sync()
		this.header.resize(HEIGHTS[home.rows.length ? home.rows[0].style : 'landscape'])
		this.setRows(home.rows)
		this.turn(0)
		if (this.current && !this.host.covered && !focused()) this.focusContent()
	}

	/** El avance de un destacado que se empezó a ver sale de "Seguir viendo". */
	sync() {
		for (const f of this.featured) {
			const now = this.home.upNext.find(i => i.id === f.id)
			if (now) f.started = true
			if (f.started) f.positionMs = now ? now.positionMs : 0
		}
	}

	turn(d) {
		const n = this.featured.length
		if (!n) return
		this.index = (this.index + d + n) % n
		const { header } = this
		header.bind(this.featured[this.index])
		header.setDots(n, this.index, d)
		this.setBackdrop(this.featured[this.index].backdrop)
		if (d) remember(this.featured[this.index].id)
		this.extend()
	}

	/** Sin destacados (biblioteca vacía o sin fondos) se arranca en la primera fila. */
	focusContent() {
		if (this.section >= 0 || this.featured.length) return super.focusContent()
		if (!this.rows.length) return false
		this.go(0)
		return true
	}

	/** Cambia solo, mientras el foco está en el carrusel y nadie toca el control ni mueve el puntero. */
	advance() {
		const now = performance.now()
		const { host } = this
		if (this.featured.length < 2 || !this.current || host.covered || document.hidden || focused() !== this.header.el) return
		const waited = now - Math.max(this.turned, host.touched)
		this.header.setProgress(waited / AUTO)
		if (waited < AUTO) return
		this.before = { item: this.featured[this.index], at: now }
		this.turned = now
		this.turn(1)
	}

	/** Si el título cambió solo justo antes de apretar OK, vale el que se estaba mirando. */
	chosen() { return this.before && performance.now() - this.before.at < 700 ? this.before.item : this.featured[this.index] }

	destroy() { super.destroy(); clearInterval(this.auto) }

	onEdge(d) {
		const now = performance.now()
		if (now - this.turned < 350) return
		this.turned = now
		this.before = null
		this.turn(d)
	}

	onItem(row, item) { row.style === 'landscape' ? this.host.play(item, { shuffle: row.mix }) : this.host.open(item) }

	onHold(row, item) {
		const { host } = this
		if (!row.mix) return host.open(item)
		const plain = (label, action) => ({ label, plain: true, action })
		host.choose(item.name, [
			plain(t('shuffle'), () => host.play(item, { shuffle: true })),
			// Una biblioteca entera no tiene ficha
			...(item.type === 'CollectionFolder' ? [] : [plain(t('view_details'), () => host.open(item))]),
			plain(t('remove_from_row'), () => { removeMix(item.id); host.changed() }),
		])
	}
}

export class DetailPage extends Page {
	constructor(host, item) {
		super(host, new Hero())
		this.item = item
		this.episodes = []
		this.next = null
		/** Novedades trae temporadas sueltas: se abre la serie completa, parada en esa. */
		this.openAt = item.type === 'Season' ? item.episode : null
		this.header.bind(item)
		this.buttons()
		this.setBackdrop(item.backdrop)
		this.refresh()
	}

	async refresh() {
		const turn = this.turn = (this.turn || 0) + 1
		try {
			const { item } = this
			const whole = item.type === 'Season' && item.seriesId
			const id = whole || item.id
			const type = whole ? 'Series' : item.type
			const series = type === 'Series'
			const alone = type === 'Person' || type === 'BoxSet'
			const [full, similar, episodes, next, contents] = await Promise.all([
				api.item(id),
				alone ? [] : api.similar(id).catch(() => []),
				series ? api.episodes(id) : [],
				series ? api.nextUp(id).catch(() => null) : null,
				type === 'BoxSet' ? api.children(id) : type === 'Person' ? api.withPerson(id) : [],
			])
			if (this.dead || turn !== this.turn) return
			this.item = full
			this.episodes = episodes
			this.next = next || episodes.find(e => !e.played) || episodes[0] || null
			this.header.bind(full)
			this.buttons()
			this.setBackdrop(full.backdrop || contents.map(c => c.backdrop).find(Boolean) || null)
			const start = startOf(episodes, this.next, this.openAt)
			const seasons = this.seasons()
			const many = seasons.length > 1
			this.setRows([
				{ title: '', style: 'season', items: many ? seasons : [], start: Math.max(0, seasons.findIndex(s => s.season === (episodes[start] || {}).season)) },
				{ title: many ? '' : t('episodes'), style: 'episode', items: episodes, start },
				{ title: type === 'Person' ? t('in_library') : t('in_collection'), style: 'poster', items: contents },
				{ title: t('cast'), style: 'person', items: full.people },
				{ title: t('similar'), style: 'poster', items: similar },
			].filter(r => r.items.length))
			const row = this.row('episode')
			if (row) this.markSeason(row.selected)
		} catch (e) {
			if (!this.dead && turn === this.turn) toast(t('load_failed', e.message))
		}
	}

	seasons() {
		const seen = new Set()
		return this.episodes.filter(e => !seen.has(e.season) && seen.add(e.season))
			.map(e => ({ id: `s${e.season}`, season: e.season, name: e.season === 0 ? t('specials') : t('season_n', e.season ?? '?') }))
	}

	markSeason(i) {
		const chips = this.row('season')
		if (!chips) return
		const n = chips.row.items.findIndex(s => s.season === (this.episodes[i] || {}).season)
		if (n >= 0 && n !== chips.active) { chips.setActive(n); chips.jump(n) }
	}

	onRow(view) {
		if (view.row.style === 'episode') view.onSelect = i => this.markSeason(i)
		if (view.row.style === 'season') view.onSelect = i => {
			this.cancelJump()
			this.seasonJump = setTimeout(() => this.showSeason(), 180)
		}
	}

	/** Lleva la fila de episodios a la temporada elegida. */
	showSeason() {
		this.cancelJump()
		const chips = this.row('season'), episodes = this.row('episode')
		if (!chips || !episodes) return
		const { season } = chips.row.items[chips.selected]
		chips.setActive(chips.selected)
		episodes.jump(this.episodes.findIndex(e => e.season === season))
	}

	cancelJump() { clearTimeout(this.seasonJump); this.seasonJump = null }

	key(k) {
		// Bajar sin esperar a que cambien los episodios: se cambian ya, para no enfocar los de antes
		if (k === 'down' && this.seasonJump) this.showSeason()
		super.key(k)
	}

	/** Con el puntero ya en otra fila, el salto pendiente la movería debajo de él. */
	point(s) {
		if (s !== this.section) this.cancelJump()
		super.point(s)
	}

	buttons() {
		const { item, host, next } = this
		const { type } = item
		const pills = []
		// Solo el principal lleva texto
		const add = (text, action) => pills.push(pill(text, action))
		const icon = (...o) => pills.push(iconPill(...o))
		if (type === 'Series') add(next ? t(next.positionMs > 0 ? 'resume_episode' : 'play_episode', next.episodeCode || '').trim() : t('play'), () => host.play(this.next || item))
		else if (type === 'BoxSet') add(t('play'), () => host.play(item))
		else if (type !== 'Person') {
			if (item.positionMs > 0) {
				add(t('resume_left', runtime(item.runtimeMs - item.positionMs)), () => host.play(item))
				icon('restart', t('from_start'), () => host.play(item, { fromStart: true }))
			} else add(t('play'), () => host.play(item))
		}
		// Una temporada dura en pantalla lo que tarda en llegar su serie
		if (type === 'Season') return this.header.setButtons(pills)
		if (type === 'Series' || type === 'BoxSet') icon('mix', t('shuffle'), () => host.play(item, { shuffle: true }))
		if (type !== 'Person' && type !== 'BoxSet') icon('seen', item.played ? t('watched') : t('mark_watched'), () => this.toggle(async () => {
			const on = !item.played
			await api.setPlayed(item.id, on)
			item.played = on
			if (on) item.positionMs = 0
		}), item.played)
		if (item.isEpisode && item.seriesId) icon('series', t('go_to_show'), () => api.item(item.seriesId).then(s => { if (this.current) host.open(s) }, () => toast(t('show_failed'))))
		icon('heart', item.favorite ? t('unfavorite') : t('favorite'), () => this.toggle(async () => {
			await api.setFavorite(item.id, !item.favorite)
			item.favorite = !item.favorite
		}), item.favorite)
		this.header.setButtons(pills)
	}

	async toggle(action) {
		if (this.saving) return
		this.saving = true
		try {
			await action()
			if (!this.dead) this.buttons()
			this.host.changed()
		} catch (e) { toast(t('save_failed')) } finally { this.saving = false }
	}

	onItem(row, item) {
		if (row.style === 'episode') this.host.play(item)
		// OK o clic en una temporada: sin esperar
		else if (row.style === 'season') this.showSeason()
		else this.host.open(item)
	}

	destroy() { super.destroy(); this.cancelJump() }
}

/** Busca mientras se escribe, con el teclado de la tele (que también dicta). */
export class SearchPage extends Page {
	constructor(host) {
		const box = el('search')
		const field = el('field f', box)
		const input = field.appendChild(document.createElement('input'))
		const message = el('message', box)
		super(host, { el: box, height: 330, focus: () => focus(field), move: () => true })
		this.input = input
		this.message = message
		input.placeholder = t('search_hint')
		input.oninput = () => this.search(input.value.trim())
		field.onpick = () => { input.blur(); input.focus() }
		input.onfocus = () => { focus(field); this.point(-1) }
		// Al confirmar en el teclado se baja a los resultados
		input.onsubmit = () => { input.blur(); if (this.rows.length) this.go(0) }
	}

	refresh() { this.search(this.input.value.trim()) }

	search(text) {
		clearTimeout(this.timer)
		const turn = this.turn = (this.turn || 0) + 1
		if (text.length < 2) { this.message.textContent = ''; this.setRows([]); return }
		this.timer = setTimeout(async () => {
			try {
				const found = await api.search(text)
				if (this.dead || turn !== this.turn) return
				this.message.textContent = found.length ? '' : t('no_results', text)
				this.setRows(found)
			} catch (e) { if (!this.dead && turn === this.turn) this.message.textContent = t('search_failed') }
		}, 300)
	}

	leave() { this.input.blur(); super.leave() }
	destroy() { super.destroy(); clearTimeout(this.timer) }
}
