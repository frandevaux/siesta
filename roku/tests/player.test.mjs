import assert from 'node:assert/strict'
import { test } from 'node:test'
import { server, app, settle, open, reports, reported, playing, asks, plays } from './context.mjs'

test('retoma, informa, pausa, busca y avisa el final', async () => {
	await open()
	await app.press('OK') // Película 2, empezada
	await reported('playing')
	const [first] = asks()
	assert.equal(first.body.MediaSourceId, 'movie2')
	assert.equal(first.body.StartTimeTicks, 600 * 1e7)
	assert.equal(first.body.EnableDirectPlay, true)
	const playing = reports('playing')[0].body
	assert.equal(playing.ItemId, 'movie2')
	assert.equal(playing.PlayMethod, 'DirectPlay')
	assert.equal(playing.SubtitleStreamIndex, -1) // apagados, aunque la tele esté en español
	await reported('playing/progress')
	assert.ok(!app.texts.includes('Hola, esto es un subtítulo'))
	await app.press('OK')
	await app.until('avisa la pausa', () => reports('playing/progress').at(-1).body.IsPaused === true)
	// Sin avisos, el servidor corta la conversión al minuto
	await app.until('sigue avisando en pausa', () => reports('playing/progress').filter(r => r.body.IsPaused).length >= 2, 20000)
	await app.press('OK', 'right', 'right')
	await app.until('busca una sola vez', () => app.video.commands.filter(c => c.startsWith('video,seek')).length > 0)
	await app.press('back')
	await settle()
	await app.press('back')
	await reported('playing/stopped')
	assert.equal(reports('activeencodings').length, 0)
	await app.sees('Quedan 1 h 50 min')
	assert.ok(app.video.commands.some(c => c.startsWith('video,stop')))
})

test('si falla el archivo pide reempaquetado y después recodificado; al salir antes de empezar libera la conversión', async () => {
	await open({ video: { fail: 5 } })
	await app.press('OK')
	await app.until('tres intentos', () => asks().length >= 3, 20000)
	assert.deepEqual(asks().slice(0, 3).map(r => [r.body.EnableDirectPlay, r.body.EnableDirectStream]), [[true, true], [false, true], [false, false]])
	assert.equal(asks()[1].body.StartTimeTicks, 600 * 1e7)
	await app.sees(/No se pudo reproducir|no se puede/i)
	await app.close()
	server.reports.length = 0
	server.noDirect = true
	await open({ video: { stall: true } })
	await app.press('OK')
	await app.until('pide el video', () => plays().length > 0)
	await settle()
	await app.press('back')
	await reported('activeencodings')
	assert.match(reports('activeencodings')[0].q.playsessionid, /^s\d+/)
	assert.equal(reports('playing/stopped').length, 0)
})
