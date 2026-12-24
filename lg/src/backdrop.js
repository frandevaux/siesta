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
		load(ref, () => this.key === key).then(art => {
			if (!art) return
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

/** Degradado con curva suave: uno lineal deja una línea visible donde termina. Medidas en partes del lienzo. */
function shade(g, x0, y0, x1, y1, from) {
	const { width, height } = g.canvas
	const grad = g.createLinearGradient(x0 * width, y0 * height, x1 * width, y1 * height)
	for (let i = 0; i <= 12; i++) {
		const t = i / 12
		grad.addColorStop(t, `rgba(0,0,0,${(from * (1 - t * t * (3 - 2 * t))).toFixed(3)})`)
	}
	g.fillStyle = grad
	g.fillRect(0, 0, width, height)
}

function shades(g, top) {
	shade(g, 0, 0, .85, 0, .88)
	shade(g, 0, 1, 0, .3, .95)
	// Arriba, para que se lean las pestañas
	shade(g, 0, 0, 0, .26, top)
}

/** Lienzo chico en memoria común: leer uno de la placa gráfica frena la pantalla. */
const smallCanvas = () => canvas(SW, SH).getContext('2d', { alpha: false, willReadFrequently: true })

/** Vidrio de los botones: el mismo fondo que tienen detrás, desenfocado y con un velo blanco. */
async function pane(from, blur) {
	const g = smallCanvas()
	g.drawImage(from, 0, 0)
	if (blur) {
		// Encima de la nítida: solo, el desenfoque se mezclaría con negro en los bordes
		g.filter = `blur(${blur}px)`
		g.drawImage(from, 0, 0)
	}
	g.filter = 'none'
	g.fillStyle = 'rgba(255,255,255,.18)'
	g.fillRect(0, 0, SW, SH)
	const img = new Image()
	img.src = g.canvas.toDataURL()
	// Decodificada de antemano, para que el botón no parpadee al cambiar
	await img.decode().catch(() => {})
	return img
}

/** Deja pasar un cuadro. Con la app oculta no hay cuadros: sigue igual. */
const frame = () => new Promise(done => {
	const timer = setTimeout(done, 100)
	requestAnimationFrame(() => { clearTimeout(timer); setTimeout(done, 0) })
})

/**
 * Prepara un fondo sin trabar la animación: la imagen se decodifica y se achica fuera del hilo principal, y el resto
 * va repartido en varios cuadros. Null si mientras tanto dejó de hacer falta.
 */
async function load(ref, wanted) {
	const response = await fetch(image(ref, W, H))
	if (!response.ok) throw new Error(`Fondo: ${response.status}`)
	const blob = await response.blob()
	if (!wanted()) return null
	const [full, tiny] = await Promise.all([createImageBitmap(blob), createImageBitmap(blob, { resizeWidth: SW + 40, resizeQuality: 'medium' })])
	try {
		await frame()
		if (!wanted()) return null
		const small = smallCanvas()
		cover(small, tiny, SW, SH)
		const top = topShade(small.getImageData(38, 3, 116, 10).data)
		shades(small, top)

		await frame()
		if (!wanted()) return null
		const sharp = canvas(W, H)
		const g = sharp.getContext('2d', { alpha: false })
		cover(g, full, W, H)
		shades(g, top)

		await frame()
		const s = smallCanvas()
		s.filter = 'blur(9px) brightness(42%)'
		// Un poco más grande que el lienzo, para que el desenfoque no oscurezca los bordes
		s.translate(-20, -11)
		cover(s, tiny, SW + 40, SH + 22)

		await frame()
		const glass = await pane(small.canvas, 5)
		await frame()
		return { sharp, soft: s.canvas, glass, softGlass: await pane(s.canvas, 0) }
	} finally {
		full.close()
		tiny.close()
	}
}
