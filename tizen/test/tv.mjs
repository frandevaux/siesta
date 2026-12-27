// Control remoto, teclado en pantalla, salida y datos de la tele, con una Samsung simulada. Uso: npm run e2e:tv (necesita ffmpeg)
import { start } from './browser.mjs'
import { serve } from './server.mjs'

const server = await serve()
const { log } = server
const BACK = 10009, OK = 13, LEFT = 37, UP = 38, RIGHT = 39, DOWN = 40, DONE = 65376, CANCEL = 65385
const { page, until, check, expected, remote, shot, on, fail, end } = await start('tv', null, 'es-AR', { ip: '', model: 'QN55Q80CAGXZD "ñ"', keys: { MediaTrackNext: 7777 } })
expected.push('ERR_', '404')
const title = () => page.textContent('.login-title')
const panel = () => page.evaluate(() => (document.querySelector('.panel-title') || {}).textContent || '')
const exited = () => page.evaluate(() => fake.exited)
const writing = () => page.evaluate(() => document.activeElement.tagName === 'INPUT')
const field = () => page.evaluate(() => (document.querySelector('.field.on input') || {}).type)

try {
	check('registra las teclas multimedia y ninguna otra', await page.evaluate(() => fake.registered.join()) === 'MediaPlayPause,MediaPlay,MediaPause,MediaStop,MediaRewind,MediaFastForward,MediaTrackPrevious,MediaTrackNext')

	// Ingreso y teclado en pantalla
	check('sin conocer la red pide la dirección', await title() === 'Tu servidor Jellyfin', await title())
	await remote(OK)
	check('OK abre el teclado', await writing())
	await page.keyboard.type(server.url)
	await remote(CANCEL)
	check('Cancelar cierra el teclado y no sale', !(await writing()) && !(await panel()) && await title() === 'Tu servidor Jellyfin')
	await remote(OK); await remote(CANCEL, { wait: 20 }); await remote(BACK)
	check('Cancelar seguido de Volver, tampoco', !(await writing()) && !(await panel()))
	await remote(OK); await remote(BACK)
	check('Volver con el teclado abierto solo lo cierra', !(await writing()) && !(await panel()))
	await remote(DONE)
	check('Listo sin un campo activo no hace nada', !(await writing()) && await title() === 'Tu servidor Jellyfin')
	await page.waitForTimeout(400); await remote(BACK)
	check('Volver en el ingreso pregunta si salir', await panel() === '¿Salir de Siesta?' && await on() === 'Cancelar', await panel())
	await shot('1-salir'); await remote(BACK)
	check('Volver otra vez lo cierra, sin salir', !(await panel()) && !(await exited()) && await field() === 'url')
	await remote(OK); await remote(DONE)
	check('Listo conecta', await until(() => document.querySelector('.login-code').textContent === '123456'))
	await remote(OK); check('usar contraseña', await field() === 'text', await field())
	await remote(OK); await page.keyboard.type('ana'); await remote(DONE)
	check('Listo pasa a la contraseña', await field() === 'password' && await writing())
	await page.keyboard.type('clave-larga'); await remote(DONE)
	check('Listo entra', await until(() => window.host && host.home && !host.login))
	check('la contraseña no queda guardada', await page.evaluate(() => !JSON.stringify(localStorage).includes('clave-larga')))
	check('se presenta con el modelo, sin caracteres raros', log.auth[log.auth.length - 1].includes('Device="Samsung QN55Q80CAGXZD "'), log.auth[log.auth.length - 1])

	// Navegación y salida
	await page.evaluate(() => host.nav.focus())
	await remote(RIGHT, { wait: 600 }); await until(() => document.querySelector('.grid .card'))
	await remote(DOWN); await remote(DOWN); await remote(RIGHT)
	check('las flechas llegan a la grilla', /Película b/.test(await on()), await on())
	await remote(OK); check('OK abre la ficha', await until(() => host.pages.length === 2))
	await remote(BACK); check('Volver cierra la ficha', await page.evaluate(() => host.pages.length === 1))
	await remote(BACK); await remote(BACK); await remote(BACK)
	check('Volver lleva hasta Inicio sin preguntar', await page.evaluate(() => host.nav.selected === 0) && !(await exited()), await panel())
	if (!(await panel())) await remote(BACK)
	check('Volver en Inicio pregunta', await panel() === '¿Salir de Siesta?', await panel())
	await remote(OK); check('Cancelar se queda', !(await panel()) && !(await exited()))
	await remote(BACK); await remote(DOWN); await remote(OK)
	check('Salir termina la app', await exited())

	// Multimedia
	await page.evaluate(() => host.play({ id: 'a', type: 'Movie', positionMs: 60000 }))
	const running = () => until(() => host.player && host.player.reporting && fake.state === 'PLAYING')
	await running()
	const paused = () => page.evaluate(() => fake.state === 'PAUSED')
	const steps = []
	for (const [code, want] of [[10252, true], [10252, false], [19, true], [415, false]]) { await remote(code); steps.push(await paused() === want) }
	check('pausa y reproducir', steps.every(Boolean), steps.join())
	const jump = async code => { const from = await page.evaluate(() => host.player.position); await remote(code, { wait: 900 }); return Math.round((await page.evaluate(() => host.player.position) - from) / 5000) * 5 }
	check('adelantar 30 s', [30, 35].includes(await jump(417)))
	check('retroceder 10 s', [-10, -5].includes(await jump(412)))
	check('Adelantar mantenido no cambia de video, aunque la tele use otro código', [30, 35].includes(await jump(7777)))
	await remote(413)
	check('Detener sale del reproductor', await page.evaluate(() => !host.player))

	// Qué se le dice al servidor
	const sent = log.infos[0].DeviceProfile
	check('el perfil no ofrece DTS ni Dolby Vision solo', !/dts|dca/i.test(JSON.stringify(sent)) && !JSON.stringify(sent).split(/["|]/).includes('DOVI') && log.infos[0].MediaSourceId === 'a')

	// Puntero
	await page.evaluate(() => host.play({ id: 'a', type: 'Movie', positionMs: 0 })); await running()
	await page.mouse.move(400, 300); await page.mouse.move(700, 400); await page.mouse.click(700, 400)
	check('un clic sobre el video lo pausa', await until(() => fake.state === 'PAUSED'))
	await shot('2-reproductor')
	await page.evaluate(() => host.closePlayer())

	// Red
	await page.evaluate(() => { host.sessionExpired(); host.login.askServer(); host.login.address.value = '' })
	await page.route('http://192.168.1.*:8096/**', r => (r.request().url().includes('//192.168.1.50:')
		? r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"Id":"y","ServerName":"Living"}' }) : r.abort()))
	await page.evaluate(() => { fake.options.ip = '192.168.1.7'; fake.network(4) })
	check('al conectarse la red busca el servidor', await until(() => /Living/.test(document.querySelector('.login-servers').textContent)))

	// Una tele que no contesta nada
	await page.addInitScript(() => { fake.options.denied = ['productinfo', 'network']; fake.options.version = undefined; tizen.tvinputdevice.registerKey = () => { throw Object.assign(new Error(), { name: 'SecurityError' }) } })
	await page.reload()
	check('sin permisos ni datos, arranca igual', await until(() => window.host && host.login && document.querySelector('.login-title').textContent))
} catch (e) { fail(e) }
server.close()
await end()
