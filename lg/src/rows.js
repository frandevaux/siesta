import { image } from './api.js'
import { el, focus, hasFocus, move, still } from './dom.js'
import { progress, runtime, sameItems, twoLines } from './models.js'
import { language, t } from './texts.js'

export const SIDE = 96
const VIEW = 1920 - 2 * SIDE

/** Medidas en píxeles: las de la versión Android (en dp) por dos. Tienen que coincidir con style.css. */
export const SPECS = {
	landscape: { w: 402, h: 226, gap: 40, height: 318 },
	episode: { w: 480, h: 270, gap: 40, height: 454 },
	poster: { w: 254, h: 380, gap: 40, height: 440 },
	person: { w: 208, h: 208, gap: 40, height: 296 },
	// Texto suelto, centrado en su lugar: inset corre la fila para que el de la primera quede alineado con lo demás
	// y el ancho depende de cuánto ocupa "Temporada 1" en cada idioma
	season: { w: language === 'es' ? 236 : 184, h: 72, gap: 0, height: 72, inset: 32 },
}
const TITLE = 68

const initials = name => { const p = name.split(' ').filter(Boolean); return [p[0], p.length > 1 && p[p.length - 1]].filter(Boolean).map(s => s[0]).join('') }

/** lines: los videos, con el nombre en dos renglones. */
export function card(item, style, lines) {
	const s = SPECS[style]
	const e = el(`card ${style} f`)
	if (style === 'season') { e.style.width = `${s.w}px`; el('label', e, item.name); return e }
	const pic = el('pic', e)
	const ref = style === 'poster' ? item.poster : style === 'person' ? item.primary : item.landscape
	el('empty', pic, style === 'person' ? initials(item.name) : style === 'poster' ? item.label : '')
	if (ref) {
		const img = new Image()
		img.decoding = 'async'
		img.onload = () => img.classList.add('ready')
		img.src = image(ref, s.w, s.h)
		pic.appendChild(img)
	}
	const done = progress(item)
	if (done > 0) el('fade', pic)
	if (done > 0) el('', el('bar', pic)).style.width = `${Math.max(3, done * 100)}%`
	else if (item.played && style !== 'person') el('check', pic)

	let line1 = item.name, line2 = '', body = ''
	if (style === 'landscape') {
		line1 = item.seriesName || item.name
		line2 = item.isEpisode ? [item.episodeCode, item.name].filter(Boolean).join(' · ')
			: item.positionMs > 0 ? t('time_left', runtime(item.runtimeMs - item.positionMs)) : String(item.year || '')
	} else if (style === 'episode') {
		line1 = item.episode != null ? `${item.episode}. ${item.name}` : item.name
		body = item.overview || ''
	} else if (style === 'person') line2 = item.role || ''
	else if (item.isVideo && lines) [line1, line2] = twoLines(item.name)
	else line1 = item.label
	if (item.isVideo) e.classList.add('named')
	const text = el('text', e)
	el('line1', text, line1)
	if (line2) el('line2', text, line2)
	if (body) el('body', text, body)
	return e
}

/** Título + tira horizontal. Solo existen en el DOM las tarjetas cercanas a la pantalla. */
export class RowView {
	/** on: {pick(row, item), hold(row, item), point(rowView)} */
	constructor(row, on) {
		this.row = row
		this.on = on
		this.spec = SPECS[row.style]
		this.step = this.spec.w + this.spec.gap
		this.titled = !!row.title
		this.height = this.spec.height + (this.titled ? TITLE : 0)
		this.el = el('row')
		if (this.titled) el('row-title', this.el, row.title)
		this.strip = el('strip', this.el)
		this.strip.style.height = `${this.spec.height}px`
		this.cards = new Map()
		this.loading = false
		this.active = -1
		this.onSelect = null
		this.offset = 0
		this.selected = Math.max(0, Math.min(row.start || 0, row.items.length - 1))
		this.arrows = [-1, 1].map(d => {
			const a = el(`arrow ${d < 0 ? 'prev' : 'next'}`, this.el, d < 0 ? '‹' : '›')
			a.style.height = `${this.spec.h}px`
			a.onclick = () => this.page(d)
			return a
		})
		this.jump(this.selected)
	}

	get max() { return Math.max(0, this.row.items.length * this.step - this.spec.gap - VIEW) }

	offsetFor(i) {
		const x = i * this.step
		let o = this.offset
		// Siempre queda visible la tarjeta siguiente (o la anterior)
		if (x + this.step + this.spec.w > o + VIEW) o = x + this.step + this.spec.w - VIEW
		if (x - this.step < o) o = x - this.step
		return Math.max(0, Math.min(this.max, o))
	}

	/** Crea las tarjetas del destino y descarta las lejanas; las que están saliendo se conservan durante la animación. */
	render() {
		const first = Math.max(0, Math.floor((this.offset - SIDE) / this.step) - 1)
		const last = Math.min(this.row.items.length - 1, Math.ceil((this.offset + VIEW + SIDE) / this.step) + 1)
		const keep = Math.ceil(1920 / this.step)
		for (const [i, c] of this.cards) if (!this.loading || i < first - keep || i > last + keep) { c.remove(); this.cards.delete(i) }
		if (!this.loading) return
		for (let i = first; i <= last; i++) {
			if (this.cards.has(i)) continue
			const item = this.row.items[i]
			const c = card(item, this.row.style)
			c.style.left = `${i * this.step}px`
			c.classList.toggle('active', i === this.active)
			c.onpick = () => this.on.pick(this.row, item)
			if (this.row.style !== 'season') c.onhold = () => this.on.hold(this.row, item)
			c.onpoint = () => { this.on.point(this); this.select(i) }
			this.cards.set(i, c)
			this.strip.appendChild(c)
		}
		this.arrows[0].classList.toggle('off', this.offset <= 0)
		this.arrows[1].classList.toggle('off', this.offset >= this.max)
	}

	setLoading(on) { if (this.loading !== on) { this.loading = on; this.render() } }

	setActive(i) {
		this.active = i
		for (const [n, c] of this.cards) c.classList.toggle('active', n === i)
	}

	select(i) {
		const changed = i !== this.selected
		this.selected = i
		focus(this.cards.get(i))
		if (changed && this.onSelect) this.onSelect(i)
	}

	scroll(offset) {
		this.offset = offset
		this.render()
		move(this.strip, SIDE - (this.spec.inset || 0) - offset, 0)
	}

	/** Mueve la selección. */
	move(delta) {
		const next = this.selected + delta
		if (next < 0 || next >= this.row.items.length) return
		this.scroll(this.offsetFor(next))
		this.select(next)
	}

	/** Flechas para el puntero del Magic Remote. */
	page(delta) {
		const size = Math.max(1, Math.floor(VIEW / this.step) - 1)
		this.scroll(Math.max(0, Math.min(this.max, this.offset + delta * size * this.step)))
	}

	focusSelected() {
		// Con el puntero la fila pudo quedar corrida lejos de lo elegido
		if (!this.cards.has(this.selected) || this.offsetFor(this.selected) !== this.offset) this.scroll(this.offsetFor(this.selected))
		return focus(this.cards.get(this.selected))
	}

	jump(i) {
		if (!this.row.items.length) return
		this.selected = Math.max(0, Math.min(this.row.items.length - 1, i))
		still(this.strip, () => this.scroll(this.offsetFor(this.selected)))
	}

	update(row) {
		if (sameItems(row.items, this.row.items)) return
		const had = hasFocus(this.strip)
		const old = this.row.items[this.selected]
		this.row = row
		for (const c of this.cards.values()) c.remove()
		this.cards.clear()
		this.jump(Math.max(0, row.items.findIndex(i => old && i.id === old.id)))
		if (had) this.focusSelected()
	}
}
