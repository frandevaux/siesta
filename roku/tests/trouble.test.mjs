// Lo que puede salir mal mirando algo: cortes de red, videos que no arrancan o se traban, temporizador y miniaturas.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { start } from './server.mjs'
import { launch, sleep } from './sim.mjs'

let server, app
beforeEach(async () => { server = await start() })
afterEach(async () => {
	await app.close()
	await server.close()
	assert.deepEqual(app.log.filter(l => /Falla en|CRASH|BRIGHTSCRIPT: ERROR: (?!ReadAsciiFile)/.test(l)), [])
})
const settle = () => sleep(1200)
const FAILED = 6, NETWORK = -1
const open = async (options = {}) => {
	app = await launch({ ...options, registry: { server: server.url, token: 'llave', user: 'u1', ...options.registry } })
	await app.sees('Seguir viendo')
	await settle()
	await app.press('down')
	await settle()
	await app.press('OK') // Película 2, empezada en 10:00
}
const reports = what => server.reports.filter(r => r.what === what)
const playing = (n = 1) => app.until(`empieza ${n}`, () => reports('playing').length >= n, 20000)
const asks = () => server.requests.filter(r => r.path.endsWith('/playbackinfo'))
const modes = () => asks().map(r => r.body.EnableDirectPlay ? 'directo' : r.body.EnableDirectStream ? 'reempaquetado' : 'convertido')
const seconds = r => r.body.StartTimeTicks / 1e7
const closed = () => app.sees('Seguir viendo', 20000)

test('corte de red: espera y sigue igual desde donde iba', async () => {
	await open()
	await playing()
	app.video.at = 900
	await sleep(1500)
	server.down = true
	app.video.playing = false
	app.media(FAILED, NETWORK)
	await sleep(4500) // un intento falla con el servidor caído
	server.down = false
	await playing(2)
	assert.deepEqual([...new Set(modes())], ['directo'])
	assert.ok(Math.abs(seconds(asks().at(-1)) - 901) <= 3, `retoma en ${seconds(asks().at(-1))}`)
})

test('si la red no vuelve, cierra y lo dice', async () => {
	await open()
	await playing()
	server.down = true
	app.video.playing = false
	app.media(FAILED, NETWORK)
	await app.sees(/No se pudo reproducir/, 40000)
	await closed()
})

test('el archivo no arranca: lo pide reempaquetado y se acuerda', async () => {
	await open({ fast: { open: 2000 }, video: { stall: true } })
	await app.until('pide el archivo', () => app.video.commands.some(c => /^video,play/.test(c)))
	app.video.stall = false
	await playing()
	assert.deepEqual(modes(), ['directo', 'reempaquetado'])
	assert.equal(seconds(asks()[1]), 600)
	await app.press('back') // esconde los controles, si están
	await settle()
	if (!app.texts.includes('Seguir viendo')) await app.press('back')
	await closed()
	await settle()
	await app.press('OK')
	await playing(2)
	assert.equal(modes().at(-1), 'reempaquetado')
})

test('ni reempaquetado ni convertido arrancan: cierra y lo dice', async () => {
	server.noDirect = true
	await open({ fast: { convert: 2000 }, video: { stall: true } })
	await app.sees('No se pudo reproducir: el video no arrancó', 30000)
	assert.deepEqual(modes(), ['directo', 'reempaquetado', 'convertido'])
	await app.until('libera cada conversión', () => reports('activeencodings').length === 3)
	assert.equal(reports('playing/stopped').length, 0)
})

test('se traba sin aviso: lo pide otra vez en el mismo lugar y, si no hay caso, cierra', async () => {
	await open({ fast: { stuck: 3000 } })
	await playing()
	app.video.at = 900
	await sleep(1500)
	app.video.playing = false
	await playing(2)
	assert.deepEqual(modes(), ['directo', 'directo'])
	assert.ok(Math.abs(seconds(asks()[1]) - 901) <= 3)
	// En pausa no es una traba
	await settle()
	await app.press('play')
	await app.until('avisa la pausa', () => reports('playing/progress').at(-1)?.body.IsPaused === true)
	await sleep(5000)
	assert.equal(asks().length, 2)
	await app.press('play')
	await settle()
	app.video.frozen = true
	app.video.playing = false
	await app.sees('No se pudo reproducir: el video se trabó', 40000)
	await closed()
	assert.equal(asks().length, 3)
	assert.ok(Math.abs(seconds(asks()[2]) - 903) <= 5, `retoma en ${seconds(asks()[2])}`)
})

test('temporizador: avisa y sale solo', async () => {
	await open({ fast: { minute: 200 } }) // 30 minutos en 6 segundos
	await playing()
	await settle()
	await app.press('options')
	await app.sees('Calidad')
	await app.press('down', 'OK')
	await app.sees('30 minutos')
	await app.press('down', 'down', 'OK')
	await app.sees('El temporizador termina en un minuto')
	await app.until('informa el final', () => reports('playing/stopped').length === 1)
	await closed()
})

test('temporizador al terminar: no sigue con el próximo', async () => {
	app = await launch({ video: { duration: 1800 }, registry: { server: server.url, token: 'llave', user: 'u1' } })
	await app.sees('Seguir viendo')
	await settle()
	await app.press('down')
	await settle()
	await app.press('right', 'OK')
	await playing()
	await settle()
	await app.press('options')
	await app.sees('Calidad')
	await app.press('down', 'OK')
	await app.sees('Al terminar este')
	await app.press('down', 'OK')
	await settle()
	app.video.playing = false
	app.media(5)
	await closed()
	await settle()
	assert.equal(asks().length, 1)
})

test('miniaturas al adelantar', async () => {
	server.movies[1].Trickplay = { movie2: server.movies[0].Trickplay.movie1 }
	await open()
	await playing()
	await settle()
	const colors = { c00000: 0, '00a000': 1, '0000c0': 2, c0c000: 3 }
	// Qué cuadro se ve, por el color del borde de abajo de la miniatura
	const quarter = () => {
		const f = app.frame
		const found = new Set()
		for (let x = 100; x < f.width - 100; x += 40) {
			const [r, g, b] = f.data.slice((830 * f.width + x) * 4)
			for (const [c, i] of Object.entries(colors)) if ([r, g, b].every((v, k) => Math.abs(v - parseInt(c.slice(k * 2, k * 2 + 2), 16)) < 24)) found.add(i)
		}
		return [...found]
	}
	const at = () => { const now = app.texts.find(t => /^\d+:\d\d(:\d\d)?$/.test(t)); return now && now.split(':').reduce((a, b) => a * 60 + +b, 0) }
	for (let i = 0; i < 6; i++) {
		await app.press('right')
		await sleep(400)
	}
	await app.press('right')
	await app.until('muestra el cuadro de ese momento', () => { const q = quarter(); return at() && q.length === 1 && q[0] === Math.floor(at() / 10) % 4 }, 3000)
	const tiles = server.requests.filter(r => r.path.includes('/trickplay/'))
	assert.ok(tiles.length > 0)
	assert.equal(new Set(tiles.map(r => r.path)).size, tiles.length, 'no baja dos veces la misma hoja')
})
