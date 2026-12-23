// Ingreso y navegación contra la demo pública de Jellyfin. Uso: npm run e2e:nav
import { start } from './browser.mjs'

const SERVER = 'https://demo.jellyfin.org/stable'
// Uno por corrida: Jellyfin anula el token anterior del mismo dispositivo
const device = `siesta-e2e-${Date.now()}-${process.pid}`
const auth = token => `MediaBrowser Client="Siesta e2e", Device="e2e", DeviceId="${device}", Version="1"${token ? `, Token="${token}"` : ''}`
const call = (path, token, body) => fetch(SERVER + path, { method: 'POST', headers: { Authorization: auth(token), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
const demo = await (await call('/Users/AuthenticateByName', '', { Username: 'demo', Pw: '' })).json()
const { page, key, shot, on, until, check, fail, end } = await start('nav')

try {
	await key('Enter')
	await page.keyboard.type(SERVER)
	await key('Enter')
	await until(() => /^\d{6}$/.test(document.querySelector('.login-code').textContent))
	const ok = await call(`/QuickConnect/Authorize?code=${await page.textContent('.login-code')}`, demo.AccessToken)
	const from = Date.now()
	const entered = await until(() => document.querySelector('.hero.on'), null, 30000)
	check('Quick Connect', ok.ok && entered, `autorizar: ${ok.status}, ${Date.now() - from} ms, ${await page.textContent('body')}`)
	console.log('  · tardó', Date.now() - from, 'ms')
	await page.waitForTimeout(1200)
	await shot('1-inicio')
	check('arranca con el foco en el carrusel', await page.evaluate(() => !!document.querySelector('.hero.on')))
	await key('ArrowRight')
	check('un toque cambia el destacado', await page.evaluate(() => host.home.index === 1))
	await key('ArrowDown'); await key('ArrowRight', 2)
	check('foco en una tarjeta con imagen', await until(() => document.querySelector('.card.on img.ready')))
	await key('Escape')
	check('Atrás vuelve arriba', await page.evaluate(() => !!document.querySelector('.hero.on')))

	await key('ArrowUp'); await key('ArrowRight')
	check('grilla de películas', await until(() => document.querySelectorAll('.grid .card').length > 0))
	await key('ArrowDown')
	check('baja a la grilla', await until(() => document.querySelector('.grid .on')))
	await key('ArrowUp'); check('sube a los filtros', /Orden/.test(await on()), await on())
	await key('Enter'); await key('ArrowDown', 2); await shot('2-orden'); await key('Enter')
	check('ordena por estreno', /Estreno/.test(await on()), await on())
	await until(() => document.querySelector('.grid .card'))

	await key('ArrowUp'); await key('ArrowRight')
	// Sin tarjetas todavía, bajar enfoca los filtros
	await until(() => host.top.type === 'Series' && document.querySelector('.grid .card'))
	await key('ArrowDown'); await key('Enter')
	check('ficha de serie', await until(() => document.querySelector('.card.episode')))
	await shot('3-serie')
	await key('ArrowDown', 2); await shot('4-episodios')
	await key('Escape'); await key('Escape')
	check('Atrás vuelve a la grilla', await page.evaluate(() => host.pages.length === 1))

	await key('ArrowUp', 3); await key('ArrowRight', 2); await page.waitForTimeout(300)
	check('pestaña Buscar', await page.evaluate(() => !!document.querySelector('.search')))
	await key('ArrowDown'); await key('Enter')
	await page.keyboard.type('dracula')
	check('busca al escribir', await until(() => document.querySelector('.card.poster')))
	await key('Enter'); check('Enter baja a resultados', await until(() => document.querySelector('.card.on')))
	await shot('5-buscar')
	await key('Escape'); await key('ArrowUp'); await key('ArrowRight'); await page.waitForTimeout(300); await key('ArrowDown', 3)
	await shot('6-ajustes')
	check('ajustes', /Intros/.test(await on()), await on())

	// Magic Remote
	await page.evaluate(() => { host.nav.select(0); host.nav.flush(); host.top.focusContent() })
	await page.waitForTimeout(600)
	const box = await page.locator('.row .card').first().boundingBox()
	await page.mouse.move(box.x + 50, box.y + 50); await page.mouse.move(box.x + 60, box.y + 60)
	check('el puntero enfoca', await page.evaluate(() => host.home.section === 0 && document.querySelector('.on') === document.querySelector('.row .card')))
	await page.mouse.wheel(0, 100); await page.waitForTimeout(600)
	check('la rueda baja de fila', await page.evaluate(() => host.home.section === 1))
	await shot('7-puntero')
	await page.locator('.nav .tab').nth(5).evaluate(e => e.click())
	await key('Escape', 1)

	await page.reload(); await page.waitForTimeout(150)
	check('segundo arranque desde la copia guardada', await page.evaluate(() => !!document.querySelector('.hero.on')))
	await page.evaluate(() => { host.sessionExpired() })
	check('cerrar sesión vuelve al ingreso', await until(() => document.querySelector('.login')))
	// La demo a veces tarda: se espera el código antes de elegir la contraseña, y la entrada tanto como la primera vez
	await until(() => /^\d{6}$/.test(document.querySelector('.login-code').textContent), null, 30000)
	await key('Enter'); await key('Enter'); await page.keyboard.type('demo'); await key('Enter', 2)
	check('usuario y contraseña', await until(() => document.querySelector('.hero.on'), null, 30000), await page.textContent('body'))
	await until(() => { const b = JSON.parse(localStorage.getItem('featured')); return b.next && !b.used })
	// La demo tiene pocos títulos: que varíen lo comprueba home.mjs
	const waiting = await page.evaluate(() => JSON.parse(localStorage.getItem('featured')).next.map(i => i.Id))
	await page.reload(); await until(() => window.host && host.home && host.home.featured.length)
	const now = await page.evaluate(() => host.home.featured.map(i => i.id))
	check('otra apertura muestra la tanda que estaba esperando', now.length > 1 && now.slice(0, 2).every(i => waiting.includes(i)), `${waiting} / ${now}`)
} catch (e) { fail(e) }
await end()
