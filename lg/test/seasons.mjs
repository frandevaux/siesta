// Temporadas sueltas de Novedades y salto entre temporadas, contra un Jellyfin simulado. Uso: npm run e2e:seasons
import { createServer } from 'node:http'
import { start } from './browser.mjs'

const SEASONS = 24, EACH = 8
const series = { Id: 's', Type: 'Series', Name: 'Serie larga', ImageTags: { Primary: 'p' }, Overview: 'Una sinopsis.', UserData: {} }
const season = (n, own) => ({ Id: `t${n}`, Type: 'Season', Name: n ? `Season ${n}` : 'Specials', IndexNumber: n, SeriesId: 's', SeriesName: series.Name, SeriesPrimaryImageTag: 'p', UserData: {}, ...(own && { ImageTags: { Primary: 'q' } }) })
// Temporadas 1 a 3 vistas; de la 4, los dos primeros; la 5, entera
const played = (s, n) => s > 0 && (s < 4 || (s === 4 && n < 3) || s === 5)
const episode = (s, n) => ({ Id: `e${s}x${n}`, Type: 'Episode', Name: `Episodio ${n}`, ParentIndexNumber: s, IndexNumber: n, SeriesId: 's', SeriesName: series.Name, RunTimeTicks: 24e9, UserData: { Played: played(s, n) } })
const all = [].concat(...Array.from({ length: SEASONS + 1 }, (_, s) => Array.from({ length: s ? EACH : 3 }, (_, i) => episode(s, i + 1))))
const latest = [season(4), season(12, true), season(5), season(0), series]
let slow = 0, next = episode(4, 5)
const asked = []

const server = createServer(async (q, r) => {
	for (const h of ['Origin', 'Headers', 'Methods']) r.setHeader(`Access-Control-Allow-${h}`, h === 'Headers' ? '*, authorization, content-type' : '*')
	if (q.method === 'OPTIONS') return r.writeHead(204).end()
	const { pathname: p, searchParams: s } = new URL(q.url, 'http://x')
	const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
	if (p.includes('/Images/')) { asked.push(p.split('/')[2]); r.setHeader('Content-Type', 'image/svg+xml'); return r.end('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>') }
	if (p === '/UserViews') return json({ Items: [{ Id: 'v', Name: 'Series', CollectionType: 'tvshows' }] })
	if (p === '/Items/Latest') return json(latest)
	if (p === '/Shows/s/Episodes') { await new Promise(r => setTimeout(r, slow)); return json({ Items: all }) }
	if (p === '/Shows/NextUp') return json({ Items: s.get('seriesId') && next ? [next] : [] })
	if (p === '/Items/s') return json(series)
	json({ Items: [] })
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))

const { page, key, shot, on, until, check, fail, end } = await start('temporadas', { server: `http://127.0.0.1:${server.address().port}`, token: 't', user: 'u' })
const row = () => page.evaluate(() => {
	const e = host.top.row('episode'), c = host.top.row('season')
	const now = e && e.row.items[e.selected]
	return { at: now && now.id, chip: c && c.row.items[c.active].name, seasons: c && c.row.items.length, card: e && e.cards.has(e.selected) }
})
const loaded = () => until(() => host.pages.length === 2 && host.top.row('episode'))
const open = async i => { await page.evaluate(i => host.open(host.home.rows[0].row.items[i]), i); await loaded(); await page.waitForTimeout(100) }
const focusedEpisode = () => page.evaluate(() => { const e = host.top.row('episode'); return document.querySelector('.on') && document.querySelector('.on') === e.cards.get(e.selected) ? e.row.items[e.selected].id : `foco en ${(document.querySelector('.on') || {}).className}` })

try {
	// Tarjetas
	await until(() => window.host && host.home && host.home.rows.length)
	if (await page.evaluate(() => host.home.section) < 0) await key('ArrowDown')
	const names = await page.evaluate(() => [...document.querySelectorAll('.poster .line1')].map(e => e.textContent).join('|'))
	check('la tarjeta de una temporada dice de qué serie es', names === 'T4 · Serie larga|T12 · Serie larga|T5 · Serie larga|Serie larga|Serie larga', names)
	check('con el póster de la serie si no tiene propio', asked.includes('s') && asked.includes('t12') && !asked.includes('t4'), asked.join())
	await shot('1-novedades')

	// Mientras carga
	slow = 700
	await key('Enter')
	const wait = await page.evaluate(() => [host.pages.length, host.top.rows.length, [...host.top.el.querySelectorAll('.hero .pill')].map(e => e.textContent).join(), host.top.header.title.textContent].join('|'))
	check('mientras carga, solo Reproducir', wait === '2|0|Reproducir|Serie larga', wait)
	await loaded(); slow = 0
	let r = await row()
	check('ficha completa: 24 temporadas y los especiales', r.seasons === 25, String(r.seasons))
	check('parada en el próximo, si es de esa temporada', r.at === 'e4x5' && r.chip === 'Temporada 4', JSON.stringify(r))
	const pills = await page.evaluate(() => [...host.top.el.querySelectorAll('.hero .pill')].map(e => e.textContent).join())
	check('botones de la serie, con el foco en el primero', pills === 'Reproducir T4 E5,Mezclar,Marcar visto,Favorito' && await on() === 'Reproducir T4 E5', `${pills} / ${await on()}`)
	await shot('2-temporada-4')
	await key('ArrowDown', 2)
	check('al bajar, el foco va a ese episodio', await focusedEpisode() === 'e4x5', await focusedEpisode())
	await page.evaluate(() => host.changed()); await page.waitForTimeout(400)
	r = await row()
	check('al refrescar conserva el lugar', r.at === 'e4x5' && r.chip === 'Temporada 4' && await focusedEpisode() === 'e4x5', JSON.stringify(r))
	await key('Escape', 2)
	check('Atrás vuelve a Novedades', await page.evaluate(() => host.pages.length === 1))

	next = episode(1, 1)
	for (const [i, at, chip, what] of [[0, 'e4x3', 'Temporada 4', 'si no, en el primero sin ver'], [1, 'e12x1', 'Temporada 12', 'una temporada lejana'], [2, 'e5x1', 'Temporada 5', 'toda vista, en el primero'], [3, 'e0x1', 'Especiales', 'los especiales'], [4, 'e1x1', 'Temporada 1', 'la serie, en el próximo']]) {
		await open(i)
		r = await row()
		check(what, r.at === at && r.chip === chip && r.card, JSON.stringify(r))
		if (i < 4) await page.evaluate(() => host.back())
	}

	// Salto entre temporadas, desde la 1
	await key('ArrowDown'); check('baja a las temporadas', await on() === 'Temporada 1', await on())
	await key('ArrowRight', 6, 20); await key('ArrowDown', 1, 30)
	check('bajar antes de los 180 ms: foco en el primero de esa temporada', await focusedEpisode() === 'e7x1' && (await row()).chip === 'Temporada 7', `${await focusedEpisode()} ${JSON.stringify(await row())}`)
	await page.waitForTimeout(400)
	check('y no se mueve después', await focusedEpisode() === 'e7x1', await focusedEpisode())
	await key('ArrowRight', 1, 50); await key('ArrowUp', 1, 100)
	check('subir vuelve a la temporada marcada', await on() === 'Temporada 7', await on())
	await key('ArrowRight', 18, 20); await key('ArrowDown', 1, 30)
	check('hasta los especiales, al final', await focusedEpisode() === 'e0x1', await focusedEpisode())
	await key('ArrowUp', 1, 100); await key('ArrowLeft', 1, 20)
	const before = (await row()).at
	await page.waitForTimeout(400); r = await row()
	check('sin bajar, espera y cambia sola', before === 'e0x1' && r.at === 'e24x1' && r.chip === 'Temporada 24' && await on() === 'Temporada 24', `${before} ${JSON.stringify(r)}`)
	await shot('3-temporada-24')

	// Puntero: de una temporada a un episodio antes de que salte
	const spot = s => page.evaluate(s => { const v = host.top.row(s), c = v.cards.get(v.selected - (s === 'season' ? 2 : 0)).getBoundingClientRect(); return [c.left + 60, c.top + 30] }, s)
	const chip = await spot('season'), pic = await spot('episode')
	await page.mouse.move(...chip); await page.mouse.move(chip[0] + 5, chip[1]); await page.mouse.move(...pic); await page.mouse.move(pic[0] + 5, pic[1])
	await page.waitForTimeout(400)
	check('puntero: lo señalado no se corre', await focusedEpisode() === 'e24x1' && (await row()).chip === 'Temporada 24', `${await focusedEpisode()} ${JSON.stringify(await row())}`)
} catch (e) { fail(e) }
server.close()
await end()
