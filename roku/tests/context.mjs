// Lo que comparten los recorridos: un servidor nuevo por prueba, la app abierta y qué se le pidió al servidor. Los archivos
// se corren a la vez, cada uno en su proceso: conviene que ninguno sea mucho más largo que los demás.
import assert from 'node:assert/strict'
import { afterEach, beforeEach } from 'node:test'
import { start } from './server.mjs'
import { launch, sleep } from './sim.mjs'

export let server, app
beforeEach(async () => { server = await start() })
afterEach(async () => {
	await app.close()
	await server.close()
	assert.deepEqual(app.log.filter(l => /Falla en|CRASH|BRIGHTSCRIPT: ERROR: (?!ReadAsciiFile)/.test(l)), [])
})
/** Cambia el servidor por otro con esas opciones. */
export const serve = async options => { await server.close(); server = await start(options) }
/** Abre la app con la sesión iniciada. */
export const enter = async (options = {}) => { app = await launch({ ...options, registry: { server: server.url, token: 'llave', user: 'u1', ...options.registry } }) }
export const settle = () => sleep(1200)
/** La abre y baja a la primera fila, con Película 2 (empezada en 10:00) enfocada. */
export const open = async options => {
	await enter(options)
	await app.sees('Seguir viendo')
	await settle()
	await app.press('down')
	await settle()
}
/** Igual, y la reproduce. */
export const watch = async options => { await open(options); await app.press('OK') }

export const reports = what => server.reports.filter(r => r.what === what)
export const reported = (what, ms) => app.until(`avisa ${what}`, () => reports(what).length > 0, ms)
export const playing = (n = 1) => app.until(`empieza ${n}`, () => reports('playing').length >= n, 20000)
export const asks = () => server.requests.filter(r => r.path.endsWith('/playbackinfo'))
export const plays = () => app.video.commands.filter(c => /^video,play/.test(c))
export const modes = () => asks().map(r => r.body.EnableDirectPlay ? 'directo' : r.body.EnableDirectStream ? 'reempaquetado' : 'convertido')
export const seconds = r => r.body.StartTimeTicks / 1e7
export const closed = () => app.sees('Seguir viendo', 20000)
