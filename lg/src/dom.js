export function el(cls, parent, text) {
	const e = document.createElement('div')
	if (cls) e.className = cls
	if (text != null) e.textContent = text
	if (parent) parent.appendChild(e)
	return e
}

export const move = (e, x, y) => { e.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)` }

/** Cambia algo sin animarlo. */
export function still(e, change) {
	e.style.transition = 'none'
	change()
	void e.offsetWidth
	e.style.transition = ''
}

export function appear(e) {
	e.classList.remove('appear')
	void e.offsetWidth
	e.classList.add('appear')
}

/**
 * Foco propio: un solo elemento encendido, sin depender del foco del navegador (que en webOS abre el teclado).
 * Cada elemento puede tener onpick (OK), onhold (OK sostenido) y onpoint (el puntero pasa por encima).
 */
let current = null
export const focused = () => (current && current.isConnected ? current : null)
export function focus(e) {
	if (!e) return false
	if (e !== current) {
		if (current) current.classList.remove('on')
		current = e
	}
	e.classList.add('on')
	return true
}
export const hasFocus = parent => { const f = focused(); return !!f && parent.contains(f) }

export function pill(text, onpick) {
	const e = el('pill f', null, text)
	e.onpick = onpick
	return e
}

/** Alinea el fondo esmerilado de cada botón con su lugar en pantalla. y = desplazamiento de la página. */
export function glaze(box, y) {
	for (const p of box.querySelectorAll('.pill')) {
		let left = 0, top = -y
		for (let e = p; e && !e.classList.contains('scroll'); e = e.offsetParent) { left += e.offsetLeft; top += e.offsetTop }
		p.style.backgroundPosition = `${-left}px ${-top}px`
	}
}

/** Mueve el foco entre hermanos; false si no hay más. */
export function step(parent, delta) {
	const f = focused()
	const next = f && f.parentNode === parent && parent.children[[...parent.children].indexOf(f) + delta]
	return next ? focus(next) : false
}

let toastTimer = 0
let toastBox = null
export function toast(text) {
	if (!toastBox) toastBox = el('toast', document.body)
	toastBox.textContent = text
	toastBox.classList.add('show')
	clearTimeout(toastTimer)
	toastTimer = setTimeout(() => toastBox.classList.remove('show'), 4000)
}

/** Lista de opciones flotante: [{label, selected, focused, plain, action}]. */
export class Panel {
	constructor(parent, title, options, close) {
		this.el = el('panel', parent)
		el('panel-title', this.el, title)
		const scroll = el('panel-list', this.el)
		this.list = el('', scroll)
		for (const o of options) {
			const r = el(`option f${o.selected ? ' tick' : ''}${o.plain ? ' plain' : ''}`, this.list, o.label)
			r.onpick = () => { close(); o.action && o.action() }
		}
		focus(this.list.children[Math.max(0, options.findIndex(o => o.focused || o.selected))])
		this.reveal()
	}
	reveal() { const f = focused(); if (f) f.scrollIntoView({ block: 'nearest' }) }
	key(k, repeats) {
		// En las pantallas el OK llega por press(); en el reproductor, por acá
		if (k === 'ok') { const f = focused(); if (!repeats && f && f.onpick) f.onpick(); return }
		if (k === 'up' || k === 'down') { step(this.list, k === 'up' ? -1 : 1); this.reveal() }
	}
	wheel(d) { this.list.parentNode.scrollTop += d * 160 }
	remove() { this.el.remove() }
}
