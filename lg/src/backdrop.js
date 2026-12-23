import { image } from './api.js'
import { el } from './dom.js'
import { topShade } from './models.js'

const W = 1920, H = 1080, SW = 192, SH = 108

/**
 * Fondo a pantalla completa, único para toda la app. Cada imagen se prepara una vez en dos versiones con los
 * degradados ya incluidos (nítida y desenfocada), así en reposo se compone una sola capa. Cada una tiene su
 * vidrio esmerilado, chico, para los botones: hace lo mismo que backdrop-filter sin su costo por cuadro.
 */
export class Backdrop {
	constructor(parent) {
		this.el = el('backdrop', parent)
		this.cache = new Map()
		this.key = null
		this.art = null
		this.blurred = false
		this.shown = null
	}

	show(ref, blur) {
		this.blurred = blur
		const key = ref && `${ref.itemId}/${ref.type}/${ref.tag}`
		if (key === this.key) return this.present()
		this.key = key
		if (!ref) { this.art = null; return this.present() }
		const ready = this.cache.get(key)
		if (ready) { this.art = ready; return this.present() }
		load(ref).then(art => {
			this.cache.set(key, art)
			// Cada fondo ocupa unos 8 MB: se guardan solo los últimos
			while (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value)
			if (this.key === key) { this.art = art; this.present() }
		}, () => {})
	}

	blur(on) { if (on !== this.blurred) { this.blurred = on; this.present() } }

	present() {
		const glass = this.art && (this.blurred ? this.art.softGlass : this.art.glass)
		if (glass !== this.glass) {
			this.glass = glass
			this.el.parentNode.style.setProperty('--glass', glass ? `url(${glass.src})` : 'none')
		}
		const next = this.art && (this.blurred ? this.art.soft : this.art.sharp)
		if (next === this.shown) return
		const old = this.shown
		this.shown = next
		clearTimeout(this.timer)
		// Nunca más de dos capas a la vez: el costo por cuadro queda acotado
		for (const c of [...this.el.children]) if (c !== old && c !== next) c.remove()
		if (old) old.classList.remove('in')
		if (next) {
			if (next.parentNode !== this.el) this.el.appendChild(next)
			void next.offsetWidth
			next.classList.add('in')
		}
		this.timer = setTimeout(() => { for (const c of [...this.el.children]) if (c !== this.shown) c.remove() }, 600)
	}
}

function canvas(w, h) {
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	return c
}

function cover(g, img, w, h) {
	const s = Math.max(w / img.width, h / img.height)
	g.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s)
}

/** Degradado con curva suave: uno lineal deja una línea visible donde termina. */
function shade(g, x0, y0, x1, y1, from) {
	const grad = g.createLinearGradient(x0, y0, x1, y1)
	for (let i = 0; i <= 12; i++) {
		const t = i / 12
		grad.addColorStop(t, `rgba(0,0,0,${(from * (1 - t * t * (3 - 2 * t))).toFixed(3)})`)
	}
	g.fillStyle = grad
	g.fillRect(0, 0, W, H)
}

/** Vidrio de los botones: el mismo fondo que tienen detrás, desenfocado y con un velo blanco. */
async function pane(from, blur) {
	const c = canvas(SW, SH)
	const g = c.getContext('2d', { alpha: false })
	g.drawImage(from, 0, 0, SW, SH)
	if (blur) {
		// Encima de la nítida: solo, el desenfoque se mezclaría con negro en los bordes
		g.filter = `blur(${blur}px)`
		g.drawImage(from, 0, 0, SW, SH)
	}
	g.filter = 'none'
	g.fillStyle = 'rgba(255,255,255,.18)'
	g.fillRect(0, 0, SW, SH)
	const img = new Image()
	img.src = c.toDataURL()
	// Decodificada de antemano, para que el botón no parpadee al cambiar
	await img.decode().catch(() => {})
	return img
}

function load(ref) {
	return new Promise((done, fail) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onerror = fail
		img.onload = async () => {
			const sharp = canvas(W, H)
			const g = sharp.getContext('2d', { alpha: false })
			cover(g, img, W, H)
			shade(g, 0, 0, W * .85, 0, .88)
			shade(g, 0, H, 0, H * .3, .95)
			// Arriba, para que se lean las pestañas. El brillo se mide en chico: leer el lienzo grande es lento
			const small = canvas(SW, SH).getContext('2d', { alpha: false })
			small.imageSmoothingQuality = 'high'
			cover(small, img, SW, SH)
			shade(g, 0, 0, 0, H * .26, topShade(small.getImageData(38, 3, 116, 10).data))

			const soft = canvas(SW, SH)
			const s = soft.getContext('2d', { alpha: false })
			s.filter = 'blur(9px) brightness(42%)'
			// Un poco más grande que el lienzo, para que el desenfoque no oscurezca los bordes
			s.translate(-20, -11)
			cover(s, img, SW + 40, SH + 22)

			const [glass, softGlass] = await Promise.all([pane(sharp, 5), pane(soft, 0)])
			done({ sharp, soft, glass, softGlass })
		}
		img.src = image(ref, W, H)
	})
}
