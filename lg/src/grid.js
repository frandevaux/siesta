import * as api from './api.js'
import { appear, el, focus, focused, glaze, hasFocus, move, pill, step, still, toast } from './dom.js'
import { sameItems, VIDEOS } from './models.js'
import { savedSort, saveSort } from './prefs.js'
import { card, SIDE, SPECS } from './rows.js'
import { t } from './texts.js'

const COLUMNS = 6
const STEP_X = SPECS.poster.w + SPECS.poster.gap

/** Biblioteca completa, en grilla de pósters. Solo existen en el DOM las filas cercanas. */
export class GridPage {
	/** library: { types, parent, name }, como en api.library. */
	constructor(host, library) {
		this.host = host
		this.library = library
		this.filterable = library.types !== 'BoxSet'
		this.videos = library.types === VIDEOS
		// Los videos llevan el nombre siempre a la vista, en dos renglones
		this.stepY = SPECS.poster.height + (this.videos ? 56 : 16)
		this.headroom = this.filterable ? 252 : 168
		this.sort = api.SORTS.find(s => s.text === savedSort(library.types)) || api.SORTS[0]
		this.genre = null
		this.unplayed = false
		this.genres = []
		this.items = []
		this.selected = 0
		this.y = 0
		this.cards = new Map()
		this.el = el('page')
		this.body = el('scroll', this.el)
		this.filters = el('filters', this.body)
		this.list = el('grid', this.body)
		this.list.style.top = `${this.headroom}px`
		this.list.style.left = `${SIDE}px`
		this.empty = el('nothing', this.el)
		if (this.filterable) this.paintFilters()
		this.refresh()
	}

	async refresh() {
		const turn = this.turn = (this.turn || 0) + 1
		if (this.filterable && !this.genres.length) api.genres(this.library).then(g => { this.genres = g; if (this.videos && g.length && !this.dead) this.paintFilters() }, () => {})
		try {
			const next = await api.library(this.library, this.sort, this.genre, this.unplayed)
			if (this.dead || turn !== this.turn) return
			// Al azar, actualizar no vuelve a barajar: lo que ya estaba queda en su lugar y lo nuevo va al final
			if (this.sort.key === 'Random' && this.items.length) {
				const places = new Map(this.items.map((it, i) => [it.id, i]))
				const place = it => places.get(it.id) ?? places.size
				next.sort((a, b) => place(a) - place(b))
			}
			this.empty.textContent = next.length ? '' : this.genre || this.unplayed ? t('nothing_matches') : t('nothing_yet')
			if (sameItems(next, this.items)) return
			const first = !this.items.length
			const had = hasFocus(this.list)
			const old = this.items[this.selected]
			this.items = next
			this.selected = Math.max(0, next.findIndex(i => old && i.id === old.id))
			this.clear()
			still(this.body, () => this.scrollTo(this.targetFor(this.selected)))
			if (first) appear(this.list)
			if (this.current) this.host.backdrop.show(this.art(), true)
			if (this.current && !this.host.covered && (had || !focused())) this.focusContent()
		} catch (e) { if (!this.dead && turn === this.turn) toast(t('library_failed')) }
	}

	art() { const i = this.items.find(x => x.backdrop); return i ? i.backdrop : null }

	paintFilters() {
		const { host, filters, library } = this
		const at = [...filters.children].indexOf(focused())
		filters.textContent = ''
		const add = (text, action) => { filters.appendChild(pill(text, action)).classList.add('small') }
		if (this.videos) add(t('shuffle'), () => host.shuffle(this.items, this.library.parent))
		add(t('sort_button', t(this.sort.text)), () => host.choose(t('sort_by'), api.SORTS.filter(s => !this.videos || !s.rated).map(s => ({
			label: t(s.text), selected: s === this.sort, action: () => { this.sort = s; saveSort(library.types, s.text); this.refilter() },
		}))))
		const genre = () => add(this.genre || t('genre'), () => host.choose(t('genre'), [null, ...this.genres].map(g => ({
			label: g || t('all_genres'), selected: g === this.genre, action: () => { this.genre = g; this.refilter() },
		}))))
		if (!this.videos) genre()
		add(`${this.unplayed ? '✓  ' : ''}${t('unwatched')}`, () => { this.unplayed = !this.unplayed; this.refilter() })
		// Los videos no suelen tener género. Va al final porque aparece cuando se sabe
		if (this.videos && this.genres.length) genre()
		if (at >= 0) focus(filters.children[at])
		glaze(filters, this.y)
	}

	refilter() {
		this.paintFilters()
		this.selected = 0
		this.items = []
		this.clear()
		this.scrollTo(0)
		this.refresh()
	}

	clear() { for (const c of this.cards.values()) c.remove(); this.cards.clear() }

	targetFor(i) {
		const row = Math.floor(i / COLUMNS)
		const rows = Math.ceil(this.items.length / COLUMNS)
		const max = Math.max(0, this.headroom + rows * this.stepY + 40 - 1080)
		// La primera fila deja ver las pestañas; en las demás queda asomada la anterior
		return row === 0 ? 0 : Math.max(0, Math.min(max, row * this.stepY + this.headroom - 220))
	}

	scrollTo(y) {
		this.y = y
		this.render()
		move(this.body, 0, -y)
		this.filters.style.opacity = Math.max(0, 1 - y / 140)
		if (y < 140) glaze(this.filters, y)
		if (this.current) this.host.scrolled(this, y)
	}

	render() {
		const top = Math.floor((this.y - this.headroom) / this.stepY)
		const from = Math.max(0, (top - 1) * COLUMNS)
		const to = Math.min(this.items.length, (top + 5) * COLUMNS)
		const keep = 2 * COLUMNS
		for (const [i, c] of this.cards) if (!this.current || i < from - keep || i >= to + keep) { c.remove(); this.cards.delete(i) }
		if (!this.current) return
		for (let i = from; i < to; i++) {
			if (this.cards.has(i)) continue
			const item = this.items[i]
			const c = card(item, 'poster', this.videos)
			c.style.left = `${(i % COLUMNS) * STEP_X}px`
			c.style.top = `${Math.floor(i / COLUMNS) * this.stepY}px`
			c.onpick = () => this.host.open(item)
			c.onpoint = () => { this.selected = i; focus(c) }
			this.cards.set(i, c)
			this.list.appendChild(c)
		}
	}

	select(i) {
		if (i < 0 || i >= this.items.length) return false
		this.selected = i
		this.scrollTo(this.targetFor(i))
		return focus(this.cards.get(i))
	}

	key(k) {
		if (hasFocus(this.filters)) {
			if (k === 'left' || k === 'right') step(this.filters, k === 'left' ? -1 : 1)
			else if (k === 'up') this.host.focusNav()
			else this.select(this.selected)
			return
		}
		const { selected: s, items } = this
		const column = s % COLUMNS
		if (k === 'left') { if (column > 0) this.select(s - 1) }
		else if (k === 'right') { if (column < COLUMNS - 1) this.select(s + 1) }
		else if (k === 'up') {
			if (s >= COLUMNS) this.select(s - COLUMNS)
			else if (this.y > 0) this.select(s)
			else if (this.filterable) focus(this.filters.children[0])
			else this.host.focusNav()
		} else if (Math.floor(s / COLUMNS) < Math.floor((items.length - 1) / COLUMNS)) this.select(Math.min(s + COLUMNS, items.length - 1))
	}

	wheel(d) {
		if (d > 0) { if (hasFocus(this.list)) this.key('down'); else this.select(this.selected) }
		else if (this.selected >= COLUMNS) this.key('up')
	}

	focusContent() { return this.items.length ? this.select(this.selected) : this.filterable && focus(this.filters.children[0]) }

	enter(animate, focusIt) {
		this.current = true
		this.el.style.display = ''
		if (animate) appear(this.el)
		this.scrollTo(this.y)
		this.host.backdrop.show(this.art(), true)
		if (focusIt) this.focusContent()
	}

	leave() {
		this.current = false
		this.el.style.display = 'none'
		this.clear()
	}

	destroy() { this.dead = true }

	toTop() {
		if (this.selected < COLUMNS || hasFocus(this.filters)) return false
		this.selected = 0
		still(this.body, () => this.scrollTo(0))
		this.focusContent()
		return true
	}
}
