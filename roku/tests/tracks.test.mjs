import assert from 'node:assert/strict'
import { test } from 'node:test'
import { server, app, settle, open, reports, reported, asks } from './context.mjs'
import { sleep } from './sim.mjs'

// El panel de opciones: se abre con *, y se elige la fila n
const pick = async (...downs) => {
	for (const n of downs) {
		for (let i = 0; i < n; i++) await app.press('down')
		await app.press('OK')
		await sleep(500)
	}
}

test('capítulos: saltar la intro y seguir con el próximo', async () => {
	server.segments.ep1x1 = [{ Type: 'Intro', StartTicks: 1e7, EndTicks: 60e7 }]
	await open({ video: { duration: 1800 } })
	await app.press('right', 'OK')
	await reported('playing')
	await app.sees('Saltar intro')
	await app.press('OK')
	await app.until('salta al final de la intro', () => app.video.commands.some(c => c === 'video,seek,60000'))
	app.video.playing = false
	app.media(5)
	await app.until('sigue el próximo', () => asks().some(r => r.path === '/items/ep1x2/playbackinfo'))
	await app.until('avisa el final del primero', () => reports('playing/stopped').some(r => r.body.ItemId === 'ep1x1'))
	await app.until('informa el segundo', () => reports('playing').some(r => r.body.ItemId === 'ep1x2'))
})

test('subtítulos en imagen, audio y calidad vuelven a pedir el video', async () => {
	await open({ registry: { prefs: { subtitlelanguage: 'es-419' } } })
	await app.press('OK')
	await reported('playing')
	assert.equal(reports('playing')[0].body.SubtitleStreamIndex, 3) // el idioma elegido en Ajustes
	await app.sees('Hola, esto es un subtítulo')
	await settle()
	await app.press('down', 'down', 'right', 'OK')
	await app.sees('Español latino')
	await pick(1)
	// El simulador no informa pistas: sin poder reconocerla, se pide el video reempaquetado con esa
	await app.until('pide el audio', () => asks().at(-1).body.AudioStreamIndex === 2)
	assert.equal(asks().at(-1).body.EnableDirectPlay, false)
	await app.until('informa el audio', () => reports('playing').at(-1).body.AudioStreamIndex === 2)
	await settle()
	await app.press('down', 'down', 'left', 'OK') // los botones recuerdan el último
	await app.sees('English PGS')
	await pick(1)
	await app.until('los incrusta el servidor', () => asks().at(-1).body.SubtitleStreamIndex === 4)
	assert.equal(asks().at(-1).body.MediaSourceId, 'movie2')
	await app.until('sigue informando', () => reports('playing').at(-1).body.SubtitleStreamIndex === 4)
	await settle()
	await app.press('options')
	await app.sees('Calidad')
	await pick(2)
	await app.sees('10 Mbps')
	await pick(3)
	await app.until('baja la calidad', () => asks().at(-1).body.MaxStreamingBitrate === 10000000)
	await app.press('back')
	await app.until('avisa el final', () => reports('playing/stopped').length > 0)
})

test('mezcla de fondo: sin subtítulos, sin tocar lo visto y sigue sola', async () => {
	server.noDirect = true
	await open()
	await app.press('right')
	await app.press('up')
	await app.press('up', 'right', 'right', 'right')
	await app.sees('Mezclar')
	await settle()
	await app.press('down', 'up', 'OK')
	await app.until('pide un video', () => asks().length > 0)
	assert.equal(asks()[0].body.SubtitleStreamIndex, -1)
	assert.equal(asks()[0].body.StartTimeTicks, 0)
	await app.until('mantiene viva la conversión', () => reports('playing/ping').length > 0)
	const one = asks()[0].path
	app.video.playing = false
	app.media(5)
	await app.until('sigue con otro', () => asks().at(-1).path !== one)
	await app.until('libera la conversión', () => reports('activeencodings').length > 0)
	await settle()
	await app.press('back')
	await settle()
	assert.equal(reports('playing').length + reports('playing/progress').length + reports('playing/stopped').length, 0)
	assert.equal(app.saved('mixes')?.length, 1)
})
