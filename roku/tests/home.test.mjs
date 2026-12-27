import assert from 'node:assert/strict'
import { test } from 'node:test'
import { server, app, enter, settle } from './context.mjs'
import { sleep } from './sim.mjs'

test('inicio: destacados que rotan, filas y se actualiza solo lo que cambió', async () => {
	await enter()
	await app.sees('Seguir viendo')
	await app.sees('Quedan 1 h 50 min')
	const first = app.texts[0]
	await app.until('el destacado cambia solo', () => app.texts[0] !== first && !/Seguir/.test(app.texts[0]), 16000)
	await app.press('right')
	await settle()
	await app.press('left')
	await settle()
	// Biblioteca de videos: su pestaña lleva el nombre
	assert.ok(app.texts.includes('Recitales'))
	assert.ok(server.asked('/users/authenticatebyname').length === 0)
})

test('inicio: el destacado que sigue aparece con su fondo, aunque tarde en bajar', async () => {
	server.slow = 2500
	await enter()
	await app.sees('Seguir viendo')
	const titles = () => app.texts.filter(t => /^(Película|Serie|Recital) \d+$/.test(t))[0]
	const pixel = () => [...app.frame.data.slice((300 * app.frame.width + 1500) * 4, (300 * app.frame.width + 1500) * 4 + 3)]
	await sleep(5000)
	const first = titles()
	const before = pixel()
	await app.until('cambia solo', () => titles() !== first, 20000)
	await sleep(1500)
	const soon = pixel()
	await sleep(3000)
	assert.notDeepEqual(soon, before)
	assert.ok(soon.every((v, i) => Math.abs(v - pixel()[i]) < 6), `${soon} y después ${pixel()}`)
})

test('ficha: visto y favorito; serie con temporadas', async () => {
	await enter()
	await app.sees('Seguir viendo')
	await settle()
	await app.press('down', 'down')
	await settle()
	await app.press('OK')
	await app.sees('Reparto y equipo')
	await settle()
	await app.press('right', 'OK')
	await app.until('marca visto', () => server.asked('/UserPlayedItems/movie1', 'POST').length === 1)
	await settle()
	await app.press('right', 'OK')
	await app.until('marca favorito', () => server.asked('/UserFavoriteItems/movie1', 'POST').length === 1)
	await settle()
	await app.press('OK')
	await app.until('desmarca favorito', () => server.asked('/UserFavoriteItems/movie1', 'DELETE').length === 1)
	await app.press('back')
	await settle()
	await app.press('down', 'OK')
	await app.sees('Reproducir T1 E1')
	assert.ok(app.texts.includes('Temporada 2') && app.texts.includes('Especiales'))
})
