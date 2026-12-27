import assert from 'node:assert/strict'
import { test } from 'node:test'
import { server, app, settle, watch, reports, playing, asks, modes, seconds, closed } from './context.mjs'
import { sleep } from './sim.mjs'

// Cortes de red y videos que no arrancan.
const FAILED = 6, NETWORK = -1

test('corte de red: espera y sigue igual desde donde iba', async () => {
	await watch()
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
	await watch()
	await playing()
	server.down = true
	app.video.playing = false
	app.media(FAILED, NETWORK)
	await app.sees(/No se pudo reproducir/, 40000)
	await closed()
})

test('el archivo no arranca: lo pide reempaquetado y se acuerda', async () => {
	await watch({ fast: { open: 2000 }, video: { stall: true } })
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
	await watch({ fast: { convert: 2000 }, video: { stall: true } })
	await app.sees('No se pudo reproducir: el video no arrancó', 30000)
	assert.deepEqual(modes(), ['directo', 'reempaquetado', 'convertido'])
	await app.until('libera cada conversión', () => reports('activeencodings').length === 3)
	assert.equal(reports('playing/stopped').length, 0)
})
