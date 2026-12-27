import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { start } from './server.mjs'
import { launch, sleep } from './sim.mjs'

let server, app
before(async () => { server = await start() })
after(async () => { await app?.close(); await server.close() })

// En el teclado de Roku: escribe y baja hasta "Listo"
async function write(text) {
	await sleep(500)
	await app.type(text)
	await app.press('down', 'down', 'down', 'down', 'OK')
	await sleep(300)
}

test('dirección donde no hay un servidor', async () => {
	app = await launch()
	await app.sees('Tu servidor Jellyfin')
	await app.press('OK')
	await write('127.0.0.1:1')
	await app.press('OK')
	await app.sees(/No.*127\.0\.0\.1:1/)
	await app.press('up', 'OK')
	await app.press('right') // el teclado abre con lo escrito
	await write('')
	assert.ok(app.texts.includes('127.0.0.1:1'))
})

test('entra con usuario y contraseña, y no guarda la contraseña', async () => {
	await app?.close()
	app = await launch({ registry: { server: server.url, servers: [{ url: server.url, name: 'Casa' }] } })
	await app.sees('123456')
	await app.press('OK')
	await app.sees('Usuario')
	await app.press('OK')
	await write('ana')
	await app.press('OK')
	await write('mal')
	await app.press('OK')
	await app.sees(/incorrect/i)
	await app.press('OK')
	await write('secreta')
	await app.press('OK')
	await app.until('se guarda la sesión', () => app.saved('token') === 'llave')
	await app.sees('Seguir viendo')
	assert.equal(app.saved('user'), 'u1')
	assert.ok(!JSON.stringify([...app.registry]).includes('secreta'))
	const login = server.asked('/users/authenticatebyname').at(-1)
	assert.equal(login.body.Username, 'ana')
	assert.match(login.auth, /^MediaBrowser Client="Siesta", Device="Roku [^"]*", DeviceId="[^"]+", Version="0\.8\.0"$/)
})

test('vuelve a abrir con la sesión recordada y la cierra', async () => {
	const registry = Object.fromEntries(['server', 'servers', 'token', 'user', 'prefs'].map(k => [k, app.saved(k)]).filter(([, v]) => v !== undefined))
	await app?.close()
	app = await launch({ registry })
	await app.sees('Seguir viendo')
	server.reject = true // el servidor dejó de aceptar la credencial
	await app?.close()
	app = await launch({ registry })
	await app.sees('123456')
	assert.equal(app.saved('token'), undefined)
	server.reject = false
	server.approved = true
	await app.sees('Seguir viendo')
	assert.equal(app.saved('token'), 'llave')
})
