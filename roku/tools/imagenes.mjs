// Dibuja los gráficos de la app. Se corre a mano cuando cambia el diseño: npm run images
import canvas from 'canvas'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const { createCanvas, loadImage, FontFace, fonts } = canvas
const OUT = new URL('../app/images/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })
fonts.add(new FontFace('D', readFileSync(new URL('../app/fonts/inter_display_bold.ttf', import.meta.url))))

const save = (name, c) => writeFileSync(OUT + name, c.toBuffer('image/png', { compressionLevel: 9 }))
function round(g, x, y, w, h, r) {
	g.beginPath()
	g.moveTo(x + r, y)
	g.arcTo(x + w, y, x + w, y + h, r)
	g.arcTo(x + w, y + h, x, y + h, r)
	g.arcTo(x, y + h, x, y, r)
	g.arcTo(x, y, x + w, y, r)
	g.closePath()
}
const svg = (body, size, view = 24) => loadImage(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${view} ${view}">${body}</svg>`))

/** Nine-patch blanco: el borde de un píxel marca en negro qué parte se estira. border dibuja solo el contorno. */
function patch(name, r, border = 0) {
	const s = r * 2 + 2
	const c = createCanvas(s + 2, s + 2)
	const g = c.getContext('2d')
	round(g, 1 + border / 2, 1 + border / 2, s - border, s - border, r - border / 2)
	if (border) { g.strokeStyle = '#fff'; g.lineWidth = border; g.stroke() } else { g.fillStyle = '#fff'; g.fill() }
	const px = g.createImageData(1, 1)
	px.data[3] = 255
	for (const at of [r, r + 1]) {
		g.putImageData(px, at + 1, 0)
		g.putImageData(px, 0, at + 1)
	}
	save(`${name}.9.png`, c)
}
for (const r of [4, 6, 20, 24, 30, 34, 36, 42, 45, 48]) patch(`r${r}`, r)
patch('field', 48, 4)
patch('ring', 34, 2)

/** Recortes de las tarjetas: lo opaco es lo que se ve. */
for (const [name, w, h, r] of [['poster', 254, 380, 20], ['landscape', 402, 226, 20], ['episode', 480, 270, 20], ['person', 208, 208, 104], ['preview', 416, 234, 16]]) {
	const c = createCanvas(w, h)
	const g = c.getContext('2d')
	round(g, 0, 0, w, h, r)
	g.fillStyle = '#fff'
	g.fill()
	save(`mask_${name}.png`, c)
}

/** Degradado con curva suave: uno lineal deja una línea visible donde termina. */
function shade(g, x0, y0, x1, y1, from) {
	const { width, height } = g.canvas
	const grad = g.createLinearGradient(x0 * width, y0 * height, x1 * width, y1 * height)
	for (let i = 0; i <= 12; i++) { const t = i / 12; grad.addColorStop(t, `rgba(0,0,0,${(from * (1 - t * t * (3 - 2 * t))).toFixed(3)})`) }
	g.fillStyle = grad
	g.fillRect(0, 0, width, height)
}
{
	const c = createCanvas(480, 270)
	const g = c.getContext('2d')
	shade(g, 0, 0, .85, 0, .88)
	shade(g, 0, 1, 0, .3, .95)
	shade(g, 0, 0, 0, .26, .6)
	save('shade.png', c)
}
{
	const c = createCanvas(8, 280)
	shade(c.getContext('2d'), 0, 1, 0, 0, .88)
	save('shade_player.png', c)
}
{
	const c = createCanvas(8, 100)
	shade(c.getContext('2d'), 0, 1, 0, 0, .65)
	save('shade_card.png', c)
}

const stroke = (d, w = 2.2) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
// Los mismos trazos que en las versiones de Google TV y LG
const HEART = 'M12,20 C5,15.5 3,12 3,8.8 A4.8,4.8 0 0 1 12,6.5 A4.8,4.8 0 0 1 21,8.8 C21,12 19,15.5 12,20 Z'
const SEEN = 'M5,12.5 L10,17.5 L19.5,7'
const cut = `<mask id="m"><rect width="24" height="24" fill="#fff"/><g transform="translate(12 12) scale(.72) translate(-12 -12)"><path d="${SEEN}" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></mask>`
const ICONS = {
	mix: stroke('M3,7 H6.5 C11,7 13,17 17.5,17 H21 M3,17 H6.5 C8.1,17 9.3,15.8 10.4,14.1 M13.6,9.9 C14.7,8.2 15.9,7 17.5,7 H21 M18,4 L21,7 L18,10 M18,14 L21,17 L18,20'),
	seen: stroke(SEEN),
	seen_on: `${cut}<circle cx="12" cy="12" r="12" fill="#fff" mask="url(#m)"/>`,
	heart: stroke(HEART),
	heart_on: `<path d="${HEART}" fill="#fff"/>`,
	restart: stroke('M4,12 A8,8 0 1 0 6.6,6.1 L4,8.5 M4,4 V8.5 H8.5'),
	series: stroke('M3,8 H21 V20 H3 Z M8,3.5 L12,8 L16,3.5'),
	tick: stroke(SEEN, 2.8),
	more: [5, 12, 19].map(x => `<circle cx="${x}" cy="12" r="1.8" fill="#fff"/>`).join(''),
	pause: '<rect x="5" y="3" width="4" height="18" fill="#fff"/><rect x="15" y="3" width="4" height="18" fill="#fff"/>',
	star: '<path d="M12,1.5 L15.1,8.6 L22.8,9.3 L17,14.4 L18.7,22 L12,18 L5.3,22 L7,14.4 L1.2,9.3 L8.9,8.6 Z" fill="#fff"/>',
}
for (const [name, body] of Object.entries(ICONS)) {
	const c = createCanvas(48, 48)
	c.getContext('2d').drawImage(await svg(body, 48), 0, 0, 48, 48)
	save(`i_${name}.png`, c)
}

// Marca de visto de las tarjetas
{
	const c = createCanvas(36, 36)
	const g = c.getContext('2d')
	g.fillStyle = 'rgba(0,0,0,.7)'
	g.beginPath(); g.arc(18, 18, 18, 0, 7); g.fill()
	g.drawImage(await svg(stroke(SEEN, 3.4), 22), 7, 7, 22, 22)
	save('check.png', c)
}

/** Puntaje de la crítica: tomate rojo si gustó y verde si no. Dibujo propio, no el logo de Rotten Tomatoes. */
for (const [name, red, leaf] of [['fresh', '#fa3c2d', '#3fa34d'], ['rotten', '#8fa53a', '#5b6b2a']]) {
	const points = Array.from({ length: 10 }, (_, i) => {
		const a = Math.PI * i / 5 - Math.PI / 2, r = i % 2 ? 11 : 32
		return `${(50 + Math.cos(a) * r).toFixed(1)},${(20 + Math.sin(a) * r * .6).toFixed(1)}`
	}).join(' ')
	const c = createCanvas(36, 36)
	c.getContext('2d').drawImage(await svg(`<ellipse cx="50" cy="56" rx="48" ry="42" fill="${red}"/><polygon points="${points}" fill="${leaf}"/>`, 36, 100), 0, 0, 36, 36)
	save(`${name}.png`, c)
}

// Aro de carga
{
	const c = createCanvas(88, 88)
	const g = c.getContext('2d')
	g.lineWidth = 8
	g.strokeStyle = 'rgba(255,255,255,.25)'
	g.beginPath(); g.arc(44, 44, 40, 0, 7); g.stroke()
	g.strokeStyle = '#fff'
	g.beginPath(); g.arc(44, 44, 40, -2.36, -.78); g.stroke()
	save('spinner.png', c)
}

// Ícono de la app y pantalla de carga: el sillón de las otras versiones
const SOFA = '<g fill="#f5f5f7"><rect x="115" y="93" width="90" height="87" rx="20"/><rect x="112" y="187" width="96" height="38" rx="14"/><rect x="85" y="150" width="21" height="75" rx="10.5"/><rect x="214" y="150" width="21" height="75" rx="10.5"/></g>'
const sofa = w => loadImage(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w * 134 / 152}" viewBox="84 92 152 134">${SOFA}</svg>`))
async function brand(name, w, h, size, background) {
	const c = createCanvas(w, h)
	const g = c.getContext('2d')
	g.fillStyle = background
	g.fillRect(0, 0, w, h)
	g.font = `${size}px D`
	const text = g.measureText('Siesta').width
	const iw = size * 1.27, ih = iw * 134 / 152, gap = size * .37
	const x = (w - iw - gap - text) / 2
	g.drawImage(await sofa(Math.round(iw)), x, (h - ih) / 2, iw, ih)
	g.fillStyle = '#f5f5f7'
	g.textBaseline = 'middle'
	g.fillText('Siesta', x + iw + gap, h / 2)
	save(name, c)
}
await brand('icon_fhd.png', 540, 405, 84, '#1c1c1e')
await brand('icon_hd.png', 290, 218, 45, '#1c1c1e')
await brand('splash_fhd.png', 1920, 1080, 150, '#000')
await brand('splash_hd.png', 1280, 720, 100, '#000')
