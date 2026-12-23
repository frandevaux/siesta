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

/** Trazos en una grilla de 24, los mismos que en Google TV. */
const ICONS = {
	mix: 'M3,7 H6.5 C11,7 13,17 17.5,17 H21 M3,17 H6.5 C8.1,17 9.3,15.8 10.4,14.1 M13.6,9.9 C14.7,8.2 15.9,7 17.5,7 H21 M18,4 L21,7 L18,10 M18,14 L21,17 L18,20',
	seen: 'M5,12.5 L10,17.5 L19.5,7',
	heart: 'M12,20 C5,15.5 3,12 3,8.8 A4.8,4.8 0 0 1 12,6.5 A4.8,4.8 0 0 1 21,8.8 C21,12 19,15.5 12,20 Z',
	restart: 'M4,12 A8,8 0 1 0 6.6,6.1 L4,8.5 M4,4 V8.5 H8.5',
	series: 'M3,8 H21 V20 H3 Z M8,3.5 L12,8 L16,3.5',
}

/** Botón redondo con un ícono: el nombre aparece debajo solo con el foco. Con active se muestra relleno. */
export function iconPill(icon, label, onpick, active = false) {
	const e = pill('', onpick)
	e.classList.add('icon')
	e.setAttribute('role', 'button')
	e.setAttribute('aria-label', label)
	const path = `<path d="${ICONS[icon]}"/>`
	const full = icon === 'seen' ? `<circle cx="12" cy="12" r="12"/><g transform="translate(12 12) scale(.72) translate(-12 -12)">${path}</g>` : path
	e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"${active ? ` class="${icon} active"` : ''}>${active ? full : path}</svg>`
	el('name', e, label)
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
