// Ingreso con contraseña, carrusel, botones esmerilados y tarjetas, contra un Jellyfin simulado. Uso: npm run e2e:home
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { start } from './browser.mjs'

const picture = filter => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', filter, '-frames:v', '1', '-f', 'mjpeg', '-q:v', '2', '-'])
const images = {
	white: picture('color=white:s=960x540'),
	// Colores que cambian a lo largo de la pantalla: un vidrio corrido se nota
	color: picture("color=black:s=960x540,format=gbrp,geq=r='255*X/W':g='255*(1-X/W)':b='255*Y/H'"),
}
const T = 1e7
const title = n => ({ Id: `m${n}`, Type: n % 4 ? 'Movie' : 'Series', Name: `Título ${n}`, ProductionYear: 2000 + n % 25, RunTimeTicks: 6000 * T, Overview: 'Una sinopsis.', Genres: ['Drama'], BackdropImageTags: ['b'], ImageTags: { Primary: 'p' }, UserData: { Played: n % 5 === 0 }, ...(n % 3 && { CriticRating: n % 2 ? 87 : 40 }) })
let size = 120
const library = () => Array.from({ length: size }, (_, i) => title(i + 1))
const RESUME = ['m1', 'm2', 'm3']
let slow = 0
let quick = true, asked = [], art = [], logins = []

const server = createServer(async (q, r) => {
	for (const h of ['Origin', 'Headers', 'Methods']) r.setHeader(`Access-Control-Allow-${h}`, h === 'Headers' ? '*, authorization, content-type' : '*')
	if (q.method === 'OPTIONS') return r.writeHead(204).end()
	let body = ''
	for await (const c of q) body += c
	const { pathname: p, searchParams: s } = new URL(q.url, 'http://x')
	const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
	const no = code => r.writeHead(code).end()
	if (p.includes('/Images/')) {
		if (p.includes('/Backdrop')) art.push(p.split('/')[2])
	 r.setHeader('Content-Type', 'image/jpeg'); return r.end(p.includes('/Backdrop') && !/\/m[1-4]\b/.test(p) ? images.color : images.white) }
	if (p === '/System/Info/Public') return json({ Id: 'x' })
	if (p === '/QuickConnect/Initiate') return quick ? json({ Code: '123456', Secret: 's' }) : no(401)
	if (p === '/QuickConnect/Connect') return json({ Authenticated: false })
	if (p === '/Users/AuthenticateByName') { const b = JSON.parse(body); logins.push(b); return b.Username === 'ana' && b.Pw === 'secreta-123' ? json({ AccessToken: 't', User: { Id: 'u' } }) : no(401) }
	if (p === '/UserItems/Resume') return json({ Items: s.get('parentId') ? [] : RESUME.map((id, i) => ({ ...title(i + 1), Type: 'Movie', Id: id, UserData: { PlaybackPositionTicks: (i + 1) * 1500 * T } })) })
	if (p === '/Items' && s.get('sortBy') === 'Random') {
		asked.push(Object.fromEntries(s))
		if (slow) await new Promise(r => setTimeout(r, slow))
		return json({ Items: library().filter(i => s.get('includeItemTypes').split(',').includes(i.Type) && !(s.get('isPlayed') === 'false' && i.UserData.Played)).sort(() => Math.random() - .5).slice(0, Number(s.get('limit'))) })
	}
	if (p === '/Items' && s.get('limit') === '1' && s.get('sortBy') === 'DateCreated') return json({ TotalRecordCount: size, Items: [{ Id: 'm1' }] })
	if (p === '/Items' && s.get('includeItemTypes') === 'Movie') return json({ Items: library().slice(0, 30) })
	const one = /^\/Items\/m(\d+)$/.exec(p)
	if (one) return json(title(Number(one[1])))
	json({ Items: [] })
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))

const { page, key, shot, on, until, check, expected, fail, end } = await start('home')
expected.push('401')
const heading = () => page.textContent('.login-title')
const help = () => page.textContent('.login-help')
const shown = () => page.evaluate(() => host.home.featured.map(i => i.id))
const kinds = () => page.evaluate(() => host.home.featured.map(i => i.type[0]).join(''))
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('featured') || '{}'))
const ready = () => until(() => { const b = JSON.parse(localStorage.getItem('featured') || '{}'); return host.home && host.home.featured.length && b.next && !b.used })
const reopen = async () => { await page.reload(); await until(() => window.host && host.home && host.home.featured.length); const ids = await shown(); await ready(); return ids }

/** Color medio de un cuadradito de la pantalla. */
async function colors(points) {
	const png = (await page.screenshot()).toString('base64')
	return page.evaluate(async ([png, points]) => {
		const img = new Image()
		img.src = `data:image/png;base64,${png}`
		await img.decode()
		const c = document.createElement('canvas')
		c.width = 1920; c.height = 1080
		const g = c.getContext('2d')
		g.drawImage(img, 0, 0)
		return points.map(([x, y]) => {
			const d = g.getImageData(x - 3, y - 3, 6, 6).data
			return [0, 1, 2].map(k => { let t = 0; for (let i = k; i < d.length; i += 4) t += d[i]; return t / 36 })
		})
	}, [png, points])
}
/** En el borde interior de cada botón sin foco se tiene que ver el fondo de ese mismo lugar, 18% más blanco. */
async function frosted(selector) {
	const boxes = await page.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => !e.classList.contains('on')).map(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top, r.bottom].map(Math.round) }), selector)
	const c = await colors([].concat(...boxes.map(([x, top, bottom]) => [[x, top + 9], [x, top - 9], [x, bottom - 9], [x, bottom + 9]])))
	let worst = 0
	for (let i = 0; i < c.length; i += 2) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(c[i][k] - (c[i + 1][k] * .82 + 255 * .18)))
	return { count: boxes.length, worst: Math.round(worst) }
}

try {
	// Servidores de la red: la tele dice su dirección y contesta uno solo
	await page.addInitScript(() => { window.PalmServiceBridge = class { call(uri) { if (/getStatus/.test(uri)) setTimeout(() => this.onservicecallback(JSON.stringify({ wifi: { state: 'connected', ipAddress: '192.168.1.7' } })), 50) } } })
	await page.route('http://192.168.1.*:8096/**', route => (route.request().url().includes('//192.168.1.50:')
		? route.fulfill({ json: { Id: 'x', ServerName: 'Casa' }, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.abort()))
	expected.push('ERR_FAILED')
	await page.reload()
	check('encuentra el servidor de la red', await until(() => document.querySelector('.login-servers .pill')) && await page.textContent('.login-servers') === 'Casa  ·  192.168.1.50:8096' && await help() === 'Elegí tu servidor o escribí su dirección.', await help())
	await shot('0-servidores')
	check('y le pone el foco', (await on()).startsWith('Casa'), await on())
	await key('ArrowUp'); await key('Enter'); await page.keyboard.type('70')
	check('muestra cómo se completa', await help() === 'Se va a probar 192.168.1.70:8096', await help())
	await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')
	// Ingreso
	await page.keyboard.type(`127.0.0.1:${server.address().port}`); await key('Enter')
	await until(() => document.querySelector('.login-code').textContent === '123456')
	check('código con las dos salidas', await page.evaluate(() => [...document.querySelectorAll('.login-buttons .pill')].map(e => e.textContent).join()) === 'Usar contraseña,Cambiar servidor' && await on() === 'Usar contraseña')
	await shot('1-codigo')
	await key('ArrowRight'); check('derecha llega a Cambiar servidor', await on() === 'Cambiar servidor')
	await key('Enter'); check('Cambiar servidor', await heading() === 'Tu servidor Jellyfin')
	await key('Enter', 2); await until(() => /Quick/.test(document.querySelector('.login-title').textContent))
	await key('Enter'); check('Usar contraseña', await heading() === 'Iniciar sesión')
	await key('Escape'); check('Atrás vuelve al código', await until(() => /Quick/.test(document.querySelector('.login-title').textContent)))
	await key('Enter'); await key('ArrowDown', 2); await key('ArrowRight')
	check('flechas: usuario, contraseña, botones', await on() === 'Usar Quick Connect', await on())
	await key('ArrowUp', 2); await key('Enter')
	await page.keyboard.type('ana'); await key('Enter')
	check('Enter en el usuario pasa a la contraseña', await page.evaluate(() => document.activeElement.type === 'password'))
	await page.keyboard.type('mala'); await key('Enter')
	check('contraseña incorrecta', await until(() => document.querySelector('.login-help').textContent === 'Usuario o contraseña incorrectos.') && await page.evaluate(() => document.querySelector('[type=password]').value === ''), await help())
	await shot('2-contrasena')
	await key('Enter'); await page.keyboard.type('secreta-123'); await key('Enter')
	check('entra', await until(() => document.querySelector('.hero.on')) && logins.length === 2)
	check('la contraseña no queda guardada', !(await page.evaluate(() => JSON.stringify(localStorage) + document.documentElement.outerHTML)).includes('secreta-123'))

	// Carrusel
	check('primera vez: carrusel con el foco', (await shown()).length === 6 && await page.evaluate(() => !!document.querySelector('.hero.on')), await on())
	await ready()
	const f = asked.slice(0, 2)
	check('pide películas y series por separado, al azar, con fondo y sin ver', f.map(i => i.includeItemTypes).sort().join() === 'Movie,Series' && f.every(i => i.sortBy === 'Random' && i.imageTypes === 'Backdrop' && i.isPlayed === 'false'), JSON.stringify(f))
	check('alterna película y serie', (await kinds()) === 'MSMSMS', await kinds())
	const seen = [...await shown()]
	let mixed = true
	let repeated = 0, instant = true, busy = false
	for (let n = 0; n < 9; n++) {
		const waiting = (await stored()).next.map(i => i.Id)
		const now = await reopen()
		instant = instant && now.join() === waiting.join()
		mixed = mixed && await kinds() === 'MSMSMS'
		repeated += now.filter(i => seen.includes(i)).length
		busy = busy || now.some(i => RESUME.includes(i))
		seen.push(...now)
	}
	// Hay 24 series sin ver y 10 aperturas usan 30: las 6 que faltan vuelven, recién cuando pasaron todas
	check('10 aperturas: solo se repiten las series, y después de agotarlas', repeated === 6 && new Set(seen.slice(0, 48)).size === 48 && new Set(seen).size === 54, `${repeated} repetidos`)
	check('con todas las series ya mostradas sigue alternando', mixed)
	check('al abrir muestra la tanda guardada', instant)
	check('nada de Seguir viendo', !busy)
	await reopen()
	await page.evaluate(() => { const b = JSON.parse(localStorage.getItem('featured')); localStorage.setItem('featured', JSON.stringify({ ...b, shown: Array.from({ length: 400 }, (_, i) => `v${i}`) })) })
	await reopen()
	check('recuerda los últimos 300', (await stored()).shown.length === 300)

	const leave = ms => page.evaluate(async ms => {
		const real = Date.now
		let hidden = true
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
		document.dispatchEvent(new Event('visibilitychange'))
		hidden = false
		Date.now = () => real() + ms
		document.dispatchEvent(new Event('visibilitychange'))
		Date.now = real
	}, ms)

	// Carrusel sin fin
	await page.evaluate(() => localStorage.removeItem('featured'))
	await reopen()
	art = []
	const grown = n => until(n => host.home.featured.length > n && !host.home.extending, n)
	const step = (d = 1) => page.evaluate(d => host.home.turn(d), d)
	const start6 = await shown(), held = (await stored()).next.map(i => i.Id)
	await step(); await grown(6)
	const long = await shown()
	check('a 5 del final suma 20 sin mover los que estaban', long.length === 26 && long.slice(0, 6).join() === start6.join(), String(long.length))
	check('sin repetidos, ni empezados, ni reservados', new Set(long).size === 26 && !long.some(i => RESUME.includes(i) || held.includes(i)))
	check('sigue alternando', (await kinds()) === 'MS'.repeat(13), await kinds())
	check('la reserva no se toca', (await stored()).next.map(i => i.Id).join() === held.join())
	await page.waitForTimeout(500)
	check('no precarga fondos: solo pide el que muestra', art.every(i => long.slice(0, 2).includes(i)), art.join())
	check('lo que pasa queda anotado como visto', (await stored()).shown[0] === long[1])

	size = 40 // 29 sin ver y sin empezar
	await page.evaluate(() => localStorage.removeItem('featured'))
	await reopen()
	const saved = (await stored()).next.map(i => i.Id)
	for (let n = 0; n < 60 && !await page.evaluate(() => host.home.complete); n++) { await step(); await until(() => !host.home.extending) }
	const all = await shown()
	check('recorre toda la biblioteca sin repetir', all.length === 29 && new Set(all).size === 29, String(all.length))
	check('lo reservado se usa solo al final', all.slice(-6).sort().join() === saved.slice().sort().join())
	const turns = await page.evaluate(() => { const h = host.home, n = h.featured.length - h.index; for (let i = 0; i < n; i++) h.turn(1); return [h.index, h.featured.length].join() })
	check('al agotarla da la vuelta', turns === '0,29', turns)
	await leave(15 * 60000); await page.waitForTimeout(500); await ready()
	check('al renovar vuelve a poder crecer', await page.evaluate(() => host.home.featured.length === 6 && !host.home.complete))
	slow = 400
	await step(); await page.waitForTimeout(100)
	await leave(15 * 60000); await page.waitForTimeout(1500)
	check('lo que llega tarde no se mezcla con la tanda nueva', (await shown()).length === 6, String((await shown()).length))
	slow = 0
	size = 120
	await reopen()

	let before = await shown()
	await leave(14 * 60000); await page.waitForTimeout(500)
	check('volver a los 14 minutos no cambia el carrusel', (await shown()).join() === before.join())
	await leave(15 * 60000); await page.waitForTimeout(500); await ready()
	const after = await shown()
	check('volver a los 15 minutos lo cambia', after.length === 6 && !after.some(i => before.includes(i)), after.join())

	size = 10 // quedan 5 sin ver y 2 vistos, sin contar lo empezado
	await page.evaluate(() => localStorage.removeItem('featured'))
	const few = await reopen()
	check('biblioteca chica: completa con lo ya visto', few.length === 6 && !few.some(i => RESUME.includes(i)), few.join())
	const next = await reopen()
	check('biblioteca chica: la tanda siguiente no es la misma', next.length === 6 && next.slice().sort().join() !== few.slice().sort().join(), next.join())
	size = 9 // quedan justo 6: todas las tandas traen los mismos
	await page.evaluate(() => localStorage.removeItem('featured'))
	const first = []
	for (let n = 0; n < 6; n++) first.push((await reopen())[0])
	// Son 4 películas y 2 series, y siempre encabeza una película
	check('con 6 títulos, cada apertura la encabeza la película siguiente', new Set(first.slice(0, 4)).size === 4 && first[4] === first[0] && first[5] === first[1], first.join())
	const same = []
	for (let n = 0; n < 6; n++) {
		const old = await page.evaluate(n => { host.home.index = n; host.home.turn(0); return host.home.featured[n].id }, n)
		await leave(15 * 60000); await page.waitForTimeout(200); await ready()
		const [now, index] = await page.evaluate(() => [host.home.featured[0].id, host.home.index])
		if (now === old || index !== 0) same.push(n)
	}
	check('al renovar arranca en el primero y nunca es el que estaba a la vista', !same.length, same.join())
	size = 120
	await page.evaluate(() => { host.home.featured[0].id = 'm1'; host.home.sync() })
	check('un destacado empezado retoma donde quedó', await page.evaluate(() => host.home.featured[0].positionMs) === 1500000)

	// Algo nuevo en el servidor
	const count = () => page.evaluate(() => { host.__n = 0; const real = host.changed; host.changed = function () { host.__n++; real.call(this) } })
	await page.evaluate(() => host.checkLibrary()); await count(); await page.evaluate(() => host.checkLibrary())
	check('sin cambios en la biblioteca no se refresca', await page.evaluate(() => host.__n) === 0)
	size = 121; await page.evaluate(() => host.checkLibrary())
	check('al agregarse un título se refresca', await page.evaluate(() => host.__n) === 1)
	size = 120
	await page.evaluate(() => host.refreshAll()); check('a mano también', await page.evaluate(() => host.__n) === 2 && await page.textContent('.toast') === 'Biblioteca actualizada')

	// Carrusel sin botones
	await reopen(); await page.waitForTimeout(400)
	const at = () => page.evaluate(() => host.home.index)
	const idle = ms => page.evaluate(ms => { host.touched = host.home.turned = performance.now() - ms }, ms)
	const dots = () => page.evaluate(() => [...document.querySelectorAll('.dot')].map(e => e.offsetWidth).join())
	check('sin botones y un solo elemento con foco', await page.evaluate(() => !document.querySelector('.carousel .pill') && document.querySelectorAll('.on').length === 1 && document.querySelector('.on') === host.home.header.el))
	check('con foco, el punto actual es una barra', await dots() === '52,12,12,12,12,12', await dots())
	await key('ArrowRight', 1, 600); check('derecha: un toque, un título', await at() === 1)
	check('el actual avanza un punto', await dots() === '12,52,12,12,12,12', await dots())
	await key('ArrowLeft', 1, 400); await key('ArrowLeft', 1, 400)
	const L = await at()
	await page.waitForTimeout(600); check('izquierda, dando la vuelta', L === 25 && await dots() === '12,12,12,12,12,52', `${L} ${await dots()}`)
	await idle(9000); await page.waitForTimeout(600); check('a los 9 s todavía no cambia solo', await at() === L)
	await idle(9900); await until(L => host.home.index === L + 1, L, 3000)
	check('a los 10 s pasa solo', await at() === L + 1)
	const [prior, first0] = await page.evaluate(L => [host.home.featured[L].id, host.home.featured[L + 1].id], L)
	await key('Enter'); check('OK justo después abre el que se estaba mirando', await page.evaluate(() => host.top.item && host.top.item.id) === prior)
	await idle(20000); await page.waitForTimeout(700)
	check('con la ficha adelante no pasa', await at() === L + 1)
	await key('Escape', 1, 800); await key('Enter')
	check('OK abre la ficha', await page.evaluate(() => host.top.item && host.top.item.id) === first0); await key('Escape', 1, 400)
	await key('ArrowUp', 1, 600); check('sin foco, un punto común', await dots() === '12,12,12,12,12,12', await dots())
	await idle(20000); await page.waitForTimeout(700); check('con el foco en las pestañas no pasa', await at() === L + 1)
	await key('ArrowDown'); await idle(9600) // faltan 400 ms: alcanza para mover el puntero antes
	await page.mouse.move(900, 300); await page.mouse.move(905, 305); await page.waitForTimeout(700)
	check('mover el puntero lo frena', await at() === L + 1, String(await at()))
	const spot = await page.locator('.carousel .arrow.next').boundingBox()
	await page.mouse.click(spot.x + 40, spot.y + 150)
	check('puntero: la flecha cambia de título sin abrir nada', await at() === L + 2 && await page.evaluate(() => host.pages.length === 1), String(await at()))
	await page.mouse.click(900, 300); await page.waitForTimeout(200)
	check('puntero: clic en el bloque abre la ficha', await page.evaluate(() => host.pages.length === 2 && host.top.item.id === host.home.featured[host.home.index].id))
	await key('Escape', 1, 400)
	await page.mouse.move(300, 850); await page.mouse.move(310, 860)
	const onCard = await page.evaluate(() => host.home.section)
	await page.mouse.move(900, 300); await page.mouse.move(905, 305)
	check('puntero: de una tarjeta vuelve al carrusel', onCard === 0 && await page.evaluate(() => host.home.section === -1 && !!document.querySelector('.hero.on')))

	// Puntaje de la crítica
	const score = n => page.evaluate(n => {
		host.home.header.bind({ ...host.home.featured[0], id: `c${n}`, critics: n, score: 7.2, badges: ['4K'] })
		const m = document.querySelector('.carousel .meta'), t = m.querySelector('.tomato')
		return [m.textContent.split('  ·  ').slice(-3).join('|'), t && t.firstChild.getAttribute('fill')].join()
	}, n)
	const marks = [await score(60), await score(59), await score(0), await score(null)]
	check('tomate rojo desde 60, verde por debajo, cero incluido', marks.slice(0, 3).join(' ') === '★ 7,2| 60 %|4K,#fa3c2d ★ 7,2| 59 %|4K,#8fa53a ★ 7,2| 0 %|4K,#8fa53a', marks.join(' '))
	check('sin dato no muestra nada', !/%/.test(marks[3]) && marks[3].endsWith(','), marks[3])

	// Primera fila entera y filas cortadas
	const rows = () => page.evaluate(() => host.home.rows.map(r => { const t = [...r.el.querySelectorAll('.line2, .pic')].map(e => e.getBoundingClientRect().bottom); return { end: Math.max(...t), o: Number(getComputedStyle(r.el).opacity) } }))
	await page.waitForTimeout(500)
	let r0 = await rows()
	check('la primera fila entra completa, con sus textos', r0[0].end > 900 && r0[0].end <= 1060 && r0[0].o === 1, JSON.stringify(r0))
	const tall = await page.evaluate(() => { const h = document.querySelector('.carousel'); return [h.querySelector('.info').getBoundingClientRect().bottom, h.querySelector('.dots').getBoundingClientRect().top, h.getBoundingClientRect().bottom, document.querySelector('.row').getBoundingClientRect().top] })
	check('textos, indicador y fila no se pisan', tall[0] < tall[1] && tall[1] < tall[2] && tall[2] <= tall[3], tall.join())
	await page.evaluate(() => { const items = host.home.rows[0].row.items; host.home.show({ rows: [0, 1, 2].map(n => ({ title: `Pósters ${n}`, style: 'poster', items, start: 0 })) }) })
	await page.waitForTimeout(500); r0 = await rows()
	check('si la primera es de pósters, también', r0[0].end > 900 && r0[0].end <= 1060 && r0[0].o === 1, JSON.stringify(r0))
	await page.evaluate(() => host.home.show(host.home.home)); await page.waitForTimeout(300)
	const peek = await page.evaluate(() => {
		const p = host.home, { tops } = p
		const seen = [80, 88, 100, 136, 300].map(space => { p.tops = tops.map(() => 1080 - space); p.scrollTo(0); return Number(p.rows[0].el.style.opacity) })
		p.tops = tops
		p.scrollTo(0)
		return seen.join()
	})
	check('una fila que asoma sin lugar para el título no se muestra', peek === '0,0,0.25,1,1', peek)

	// Contraste de los datos y la descripción
	const text = await page.evaluate(() => ['.carousel .meta', '.carousel .overview'].map(s => { const c = getComputedStyle(document.querySelector(s)); return `${c.color} ${c.textShadow !== 'none'}` }).join())
	check('datos y descripción al 92 % con sombra', text === 'rgba(245, 245, 247, 0.92) true,rgba(245, 245, 247, 0.92) true', text)

	// Vidrio
	const solid = async id => { await page.evaluate(id => { host.home.featured = [{ ...host.home.featured[0], id, name: 'Vidrio', backdrop: { itemId: id, type: 'Backdrop', tag: 'b' } }]; host.home.complete = true; host.home.index = 0; host.home.turn(0) }, id); await page.waitForTimeout(1200) }
	await solid('m7')
	check('sin backdrop-filter', await page.evaluate(() => [...document.querySelectorAll('*')].every(e => ['none', undefined].includes(getComputedStyle(e).backdropFilter))))
	// Contraste (WCAG) de cada pestaña contra lo que tiene detrás, sin contar la sombra. Blanco puro es el peor caso posible
	const readable = async () => {
		const tabs = await page.evaluate(() => [...document.querySelectorAll('.tab:not(.on)')].map(e => { const r = e.getBoundingClientRect(); return { at: [Math.round(r.left + 22), Math.round(r.top + 42)], alpha: Number((/, ([\d.]+)\)$/.exec(getComputedStyle(e).color.replace(/^rgb\(.*/, ', 1)')) || [])[1]) } }))
		const light = c => c.map(v => v / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [.2126, .7152, .0722][i], 0)
		const back = await colors(tabs.map(t => t.at))
		return Math.min(...back.map((c, i) => (light(c.map(v => 245 * tabs[i].alpha + v * (1 - tabs[i].alpha))) + .05) / (light(c) + .05)))
	}
	await solid('m4'); await shot('4-pestanas-fondo-blanco')
	let contrast = await readable()
	check('las pestañas se leen sobre una imagen blanca', contrast >= 3, contrast.toFixed(2))
	console.log('  · contraste mínimo', contrast.toFixed(2))
	const [top, below] = await colors([[1800, 20], [1800, 300]])
	check('el sombreado oscurece arriba y termina antes del 28 % de la pantalla', top[0] < 70 && below[0] > 250, `${top} / ${below}`)
	const tabs = () => page.evaluate(() => {
		const css = (e, p) => getComputedStyle(e, p)
		const nav = document.querySelector('.nav'), now = document.querySelector('.tab.now'), other = document.querySelector('.tab:not(.now)'), m = css(now, '::after')
		return { nav: [css(nav).backgroundColor, css(nav).backgroundImage, css(nav, '::before').content].join(), now: css(now).color, back: css(now).backgroundColor, other: css(other).color, shadow: css(other).textShadow !== 'none', mark: m.content === 'none' ? '' : `${m.width} ${m.height} ${m.backgroundColor}` }
	})
	let t = await tabs()
	check('sin barra ni vidrio detrás', t.nav === 'rgba(0, 0, 0, 0),none,none', t.nav)
	check('la actual, blanca con rayita; las otras al 80 % con sombra', t.now === 'rgb(255, 255, 255)' && t.back === 'rgba(0, 0, 0, 0)' && t.mark === '28px 5px rgb(255, 255, 255)' && t.other === 'rgba(245, 245, 247, 0.8)' && t.shadow, JSON.stringify(t))
	await key('ArrowUp'); t = await tabs()
	check('con foco, píldora blanca con texto negro y sin rayita', t.now === 'rgb(0, 0, 0)' && t.back === 'rgb(255, 255, 255)' && !t.mark, JSON.stringify(t))
	await key('ArrowDown')
	await solid('m7'); await key('Enter')
	await until(() => host.pages.length === 2); await page.waitForTimeout(1200)
	let g = await frosted('.page:not([style*="none"]) .hero .pill')
	check('botones de la ficha: se ve el fondo de su lugar', g.count >= 2 && g.worst < 14, JSON.stringify(g))
	check('el botón enfocado sigue blanco', await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.pill.on')); return s.backgroundColor === 'rgb(255, 255, 255)' && s.backgroundImage === 'none' }))
	check('la ficha también lleva el puntaje de la crítica', /87 %/.test(await page.evaluate(() => host.top.el.querySelector('.meta').textContent)))
	await shot('3-vidrio')
	await key('Escape')

	// Tarjetas
	await key('ArrowDown'); await until(() => document.querySelectorAll('.landscape .bar').length === 3 && [...document.querySelectorAll('.landscape img')].every(i => i.classList.contains('ready')))
	const bar = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.bar')); return [s.boxShadow, s.borderTopWidth, s.backgroundColor].join() })
	check('barra sin borde y pista blanca translúcida', bar === 'none,0px,rgba(255, 255, 255, 0.35)', bar)
	await page.waitForTimeout(600)
	const box = await page.evaluate(() => { const r = document.querySelectorAll('.landscape .bar')[1].getBoundingClientRect(); return [r.left, r.right, r.top + r.height / 2].map(Math.round) })
	const [fill, rail] = await colors([[box[0] + 20, box[2]], [box[1] - 20, box[2]]])
	check('sobre una imagen blanca se distingue lo visto', fill[0] > 245 && rail[0] < 185, `${fill} / ${rail}`)
	await shot('5-barra')
	check('al bajar en Inicio el vidrio es el del fondo desenfocado', await page.evaluate(() => { const { art, glass } = host.backdrop; return glass === art.softGlass && glass !== art.glass }))
	await key('Escape'); await key('ArrowUp'); await key('ArrowRight'); await until(() => document.querySelector('.grid .card')); await page.waitForTimeout(1200)
	check('los filtros llevan vidrio alineado', await page.evaluate(() => [...document.querySelectorAll('.filters .pill')].every(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return /^url/.test(s.backgroundImage) && s.backgroundPosition === `${-Math.round(r.left)}px ${-Math.round(r.top)}px` })))
	g = await frosted('.filters .pill')
	check('los filtros muestran el fondo desenfocado que tienen detrás', g.count === 3 && g.worst < 8, JSON.stringify(g))
	await shot('6-filtros')
	contrast = await readable()
	console.log('  · contraste mínimo desenfocado', contrast.toFixed(2))
	check('las pestañas se leen sobre el fondo desenfocado', contrast >= 3, contrast.toFixed(2))

	// Cierre de sesión y servidor sin Quick Connect
	quick = false
	slow = 400
	size = 5 // no alcanza: después de esta respuesta pediría más
	asked = []
	await page.evaluate(() => { localStorage.removeItem('featured'); host.home.prepare() })
	await page.waitForTimeout(150)
	await page.evaluate(() => host.sessionExpired())
	check('cerrar sesión borra los destacados', await page.evaluate(() => localStorage.getItem('featured')) === null)
	await page.waitForTimeout(700)
	check('con la sesión cerrada no sigue pidiendo ni guarda nada', asked.length === 2 && await page.evaluate(() => localStorage.getItem('featured')) === null, String(asked.length))
	check('sin Quick Connect pasa directo a la contraseña', await until(() => document.querySelector('.login-title').textContent === 'Iniciar sesión') && /no tiene Quick Connect/.test(await help()), await help())
	await key('Escape')
	check('ahí Atrás lleva a cambiar de servidor', await heading() === 'Tu servidor Jellyfin', await heading())
} catch (e) { fail(e) }
server.close()
await end()
