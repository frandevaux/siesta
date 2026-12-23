import { image } from './api.js'
import { appear, el, focus, focused, glaze, hasFocus, move, step, still } from './dom.js'
import { runtime } from './models.js'
import { RowView } from './rows.js'

const GAP = 36

/** Bloque principal: logo o título, datos, sinopsis y botones, sobre el fondo. */
export class Hero {
	constructor() {
		this.el = el('hero')
		this.info = el('info', this.el)
		this.logo = this.info.appendChild(document.createElement('img'))
		this.logo.className = 'logo'
		this.title = el('title', this.info)
		this.episode = el('episode-name', this.info)
		this.meta = el('meta', this.info)
		this.overview = el('overview', this.info)
		this.buttons = el('buttons', this.el)
		this.dots = el('dots', this.el)
		this.height = 720
	}

	setDots(count, now) {
		this.dots.textContent = ''
		if (count > 1) for (let i = 0; i < count; i++) el(i === now ? 'dot now' : 'dot', this.dots)
	}

	setButtons(pills) {
		const i = [...this.buttons.children].indexOf(focused())
		this.buttons.textContent = ''
		for (const p of pills) this.buttons.appendChild(p)
		if (i >= 0) this.focus(Math.min(i, pills.length - 1))
		this.align()
	}

	/** Sin argumento, en la misma posición que antes. */
	align(y = this.y || 0) { this.y = y; glaze(this.buttons, y) }
	focus(i = 0) { return focus(this.buttons.children[i]) }
	move(d) { return step(this.buttons, d) }

	bind(it) {
		if (this.shown !== it.id) {
			if (this.shown) appear(this.info)
			this.shown = it.id
			this.bindTitle(it)
		}
		this.episode.textContent = it.isEpisode ? [it.episodeCode, it.name].filter(Boolean).join(' · ') : ''
		this.meta.textContent = [
			it.type === 'Series' && 'Serie',
			it.genres.slice(0, 2).join(', '),
			it.year,
			it.runtimeMs > 0 && it.type !== 'Series' && it.type !== 'BoxSet' && runtime(it.runtimeMs),
			it.rating,
			it.score > 0 && `★ ${it.score.toFixed(1).replace('.', ',')}`,
			...it.badges,
		].filter(Boolean).join('  ·  ')
		this.overview.textContent = (it.overview || '').replace(/<[^>]*>/g, ' ').trim()
	}

	bindTitle(it) {
		const { logo, title } = this
		logo.style.display = 'none'
		logo.onload = logo.onerror = null
		logo.removeAttribute('src')
		title.textContent = it.seriesName || it.name
		title.style.visibility = ''
		title.style.display = ''
		if (!it.logo) return
		title.style.visibility = 'hidden'
		logo.onload = () => { logo.style.display = ''; title.style.display = 'none' }
		logo.onerror = () => { title.style.visibility = '' }
		logo.src = image(it.logo, 660, 192)
	}
}

/** Pantalla = encabezado + filas. El desplazamiento vertical mueve un único contenedor. */
export class Page {
	constructor(host, header) {
		this.host = host
		this.header = header
		this.el = el('page')
		this.body = el('scroll', this.el)
		this.body.appendChild(header.el)
		this.rows = []
		this.tops = []
		this.section = -1
		this.current = false
		this.backdrop = null
		this.y = 0
	}

	targetFor(s) {
		if (s < 0 || s >= this.rows.length) return 0
		const last = this.rows.length - 1
		const max = this.tops[last] + this.rows[last].height + 56 - 1080
		return Math.max(0, Math.min(max, this.tops[s] - 104))
	}

	scrollTo(y) {
		this.y = y
		move(this.body, 0, -y)
		this.header.el.style.opacity = Math.max(0, 1 - y / 380)
		if (this.header.align && y < 380) this.header.align(y)
		// Lo que queda asomado arriba se desvanece en vez de verse cortado
		this.rows.forEach((r, i) => { r.el.style.opacity = Math.max(0, Math.min(1, (this.tops[i] + r.height - y - 48) / 120)) })
		if (this.current) this.host.scrolled(this, y)
	}

	updateLoading() {
		this.rows.forEach((r, i) => r.setLoading(this.current && i >= this.section - 1 && i <= this.section + 2))
	}

	go(s, focusIt = true) {
		this.section = s
		this.updateLoading()
		this.scrollTo(this.targetFor(s))
		this.host.backdrop.blur(s >= 0)
		if (focusIt) this.focusContent()
	}

	setBackdrop(ref) {
		this.backdrop = ref
		if (this.current) this.host.backdrop.show(ref, this.section >= 0)
	}

	setRows(next) {
		// Mismas filas con otros datos: se actualizan en el lugar y no se pierde la posición
		const same = this.rows.length === next.length && this.rows.every((r, i) => r.row.title === next[i].title && r.row.style === next[i].style)
		if (same) return this.rows.forEach((r, i) => r.update(next[i]))
		const had = this.section >= 0
		for (const r of this.rows) r.el.remove()
		this.section = -1
		const on = {
			pick: (row, item) => this.onItem(row, item),
			hold: (row, item) => this.onHold(row, item),
			point: view => this.point(this.rows.indexOf(view)),
		}
		let y = this.header.height
		this.tops = []
		this.rows = next.map(row => {
			const r = new RowView(row, on)
			r.el.style.top = `${y}px`
			this.tops.push(y)
			y += r.height + GAP
			this.body.appendChild(r.el)
			this.onRow(r)
			return r
		})
		this.updateLoading()
		still(this.body, () => this.scrollTo(0))
		// Tapada por otra pantalla, el reproductor o un panel no puede pedir el foco: se lo sacaría
		if (had && this.current) this.go(-1, !this.host.covered)
	}

	/** El puntero entró en otra fila: cambia la sección sin mover la pantalla. */
	point(s) {
		if (s === this.section) return
		this.section = s
		this.updateLoading()
		this.host.backdrop.blur(s >= 0 || this.y > 0)
	}

	row(style) { return this.rows.find(r => r.row.style === style) }

	onRow() {}
	onItem(row, item) { this.host.open(item) }
	onHold(row, item) { this.host.open(item) }
	/** Izquierda o derecha más allá de los botones. */
	onEdge() {}
	refresh() {}

	enter(animate, focusIt) {
		this.current = true
		this.el.style.display = ''
		if (animate) appear(this.el)
		if (this.header.align) this.header.align()
		this.host.backdrop.show(this.backdrop, this.section >= 0)
		this.updateLoading()
		this.host.scrolled(this, this.y)
		if (focusIt) this.focusContent()
	}

	leave() {
		this.current = false
		this.el.style.display = 'none'
		this.updateLoading()
	}

	destroy() { this.dead = true }

	focusContent() { return this.section < 0 ? this.header.focus() : this.rows[this.section].focusSelected() }

	key(k) {
		if (k === 'down') { if (this.section < this.rows.length - 1) this.go(this.section + 1) }
		else if (k === 'up') { if (this.section >= 0) this.go(this.section - 1); else if (this.y > 0) this.go(-1); else this.host.focusNav() }
		else {
			const d = k === 'left' ? -1 : 1
			if (this.section >= 0) this.rows[this.section].move(d)
			else if (!hasFocus(this.header.el)) this.focusContent()
			else if (!this.header.move(d)) this.onEdge(d)
		}
	}

	wheel(d) { if (d > 0 || this.section >= 0) this.key(d > 0 ? 'down' : 'up') }

	/** Atrás vuelve primero al comienzo, como en tvOS. */
	toTop() {
		if (this.section < 0) return false
		this.go(-1)
		return true
	}
}
