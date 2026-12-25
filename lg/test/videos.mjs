// Pestaña de recitales y otros videos, contra un Jellyfin simulado. Uso: npm run e2e:videos
import { createServer } from 'node:http'
import { start } from './browser.mjs'

const NAMES = ['The Strokes - Coachella 2026', 'Tyler, The Creator - Lollapalooza Argentina 2026', 'Babasónicos', 'Rosalía - Lollapalooza', 'Conociendo Rusia - Vivo', 'Paul McCartney - River Plate', 'Lorde - Buenos Aires', 'Fito Páez - Ferro']
const all = NAMES.map((Name, i) => ({ Id: `v${i}`, Type: i % 2 ? 'MusicVideo' : 'Video', Name, ProductionYear: 2026, RunTimeTicks: 36e9, ImageTags: { Primary: 'p' }, UserData: { Played: i === 5 } }))
const film = { Id: 'f', Type: 'Movie', Name: 'Peli', RunTimeTicks: 6e10, ImageTags: { Primary: 'p' }, UserData: {} }
const LIBRARIES = [{ Id: 'L1', Name: 'Shows en vivo', CollectionType: 'homevideos' }, { Id: 'L2', Name: 'Clips', CollectionType: 'musicvideos' }]
let libraries = 1
const asked = []

const server = createServer((q, r) => {
	for (const h of ['Origin', 'Headers', 'Methods']) r.setHeader(`Access-Control-Allow-${h}`, h === 'Headers' ? '*, authorization, content-type' : '*')
	if (q.method === 'OPTIONS') return r.writeHead(204).end()
	const { pathname: p, searchParams: s } = new URL(q.url, 'http://x')
	const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
	const types = s.get('includeItemTypes') || ''
	if (p.includes('/Images/')) { r.setHeader('Content-Type', 'image/svg+xml'); return r.end('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>') }
	if (p === '/UserViews') return json({ Items: [{ Id: 'm', Name: 'Películas', CollectionType: 'movies' }, ...LIBRARIES.slice(0, libraries), { Id: 'x', Name: 'Música', CollectionType: 'music' }] })
	if (p === '/Items/Latest') { asked.push(`latest ${s.get('parentId')} ${types}`); return json(s.get('parentId') === 'm' ? [film] : all) }
	if (p === '/Items' && s.get('ids')) return json({ Items: s.get('ids') === 'L1' ? [{ ...LIBRARIES[0], Type: 'CollectionFolder', UserData: {} }] : [] })
	if (p === '/Items' && s.get('searchTerm')) return json({ Items: types.includes('Video') ? all.filter(v => v.Name.toLowerCase().includes(s.get('searchTerm'))) : [] })
	if (p === '/Items' && types === 'Video,MusicVideo') { asked.push(`grid ${s.get('parentId')} ${s.get('sortBy')}`); return json({ Items: s.get('filters') ? all.filter(v => !v.UserData.Played) : all }) }
	const one = all.find(v => p === `/Items/${v.Id}`)
	if (one) return json(one)
	json({ Items: [] })
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))

const { page, key, shot, on, until, check, expected, fail, end } = await start('videos', { server: `http://127.0.0.1:${server.address().port}`, token: 't', user: 'u' })
const tabs = () => page.evaluate(() => [...document.querySelectorAll('.tab')].map(e => e.textContent).join('|'))
const grid = () => until(() => host.top.items && host.top.items.length)
const ALL = 'Inicio|Películas|Series|Shows en vivo|Colecciones|Buscar|Ajustes'
// El reproductor de verdad se prueba aparte: acá no hay video y se cierra solo. Alcanza con lo que se le pidió
expected.push('No se pudo abrir')
const played = async () => { await until(() => window.last && !host.player); return page.evaluate(() => { const r = window.last; window.last = null; return r }) }

try {
	await until(() => window.host && host.home && host.home.rows.length)
	await page.evaluate(() => { let now = null; Object.defineProperty(host, 'player', { get: () => now, set(p) { now = p; if (p) window.last = { ids: p.queue.slice().sort().join(), ambient: p.ambient } } }) })
	check('aparece la pestaña con el nombre de la biblioteca', await tabs() === ALL, await tabs())
	check('las novedades se piden solo de videos', asked.includes('latest L1 Video,MusicVideo') && asked.includes('latest m '), asked.join('; '))
	const titles = await page.evaluate(() => host.home.rows.map(r => r.row.title).join('|'))
	check('Inicio tiene su fila', titles.includes('Novedades en Shows en vivo'), titles)
	check('no aparece en el carrusel', await page.evaluate(() => host.home.featured.length === 0))

	await page.evaluate(() => host.nav.focus())
	await key('ArrowRight', 3); await page.waitForTimeout(400); await grid()
	check('se abre al pasar por ella', await on() === 'Shows en vivo' && asked.includes('grid L1 SortName'), asked.join('; '))
	const cards = await page.evaluate(() => [...document.querySelectorAll('.grid .card')].map(c => ({ a: c.querySelector('.line1').textContent, b: (c.querySelector('.line2') || {}).textContent, o: getComputedStyle(c.querySelector('.text')).opacity, bottom: c.querySelector('.text').getBoundingClientRect().bottom, top: c.getBoundingClientRect().top })))
	check('artista y evento en dos renglones, a la vista sin foco', cards[0].a === 'The Strokes' && cards[0].b === 'Coachella 2026' && cards[1].a === 'Tyler, The Creator' && cards[2].a === 'Babasónicos' && !cards[2].b && cards.every(c => c.o === '1'), JSON.stringify(cards))
	check('el texto no toca la fila de abajo, ni enfocado', cards[6].top - cards[0].bottom >= 20, `${cards[6].top} ${cards[0].bottom}`)
	const pills = () => page.evaluate(() => [...host.top.filters.children].map(e => e.textContent).join('|'))
	check('botones: Mezclar, orden y sin ver; género solo si hay', await pills() === 'Mezclar|Orden: Nombre|Sin ver', await pills())
	await shot('1-pestaña')

	await key('ArrowDown'); await key('ArrowUp')
	check('de la primera fila se sube a Mezclar', await on() === 'Mezclar', await on())
	await key('Enter', 1, 500)
	let p = await played()
	check('mezcla todo, de fondo', p && p.ambient && p.ids === 'v0,v1,v2,v3,v4,v5,v6,v7', JSON.stringify(p))
	await until(() => host.home.rows.some(r => r.row.mix))
	const mix = await page.evaluate(() => { const r = host.home.rows.find(r => r.row.mix); return r && r.row.items.map(i => i.name).join() })
	check('la biblioteca queda a mano en Inicio', mix === 'Shows en vivo', String(mix))

	await key('ArrowRight', 1); await key('Enter', 1, 300)
	const sorts = await page.evaluate(() => [...host.panel.el.querySelectorAll('.f')].map(e => e.textContent).join('|'))
	check('no se ordena por puntaje', sorts.includes('Estreno') && !sorts.includes('Puntaje'), sorts)
	await key('Escape', 1, 300)
	await key('ArrowRight', 1); await key('Enter', 1, 500); await until(() => host.top.items.length === 7)
	await key('ArrowLeft', 2); await key('Enter', 1, 500)
	p = await played()
	check('con un filtro, mezcla solo lo que se ve', p && p.ids === 'v0,v1,v2,v3,v4,v6,v7', JSON.stringify(p))

	await key('ArrowDown'); await key('Enter', 1, 600)
	const hero = await page.evaluate(() => [host.pages.length, host.top.header.title.textContent, [...host.top.el.querySelectorAll('.hero .pill')].map(e => e.textContent || e.getAttribute('aria-label')).join()].join('|'))
	check('la ficha se abre y se puede reproducir', hero.startsWith('2|The Strokes - Coachella 2026|Reproducir,'), hero)
	await shot('2-ficha')
	await page.evaluate(() => host.back()); await page.waitForTimeout(300)

	const menu = await page.evaluate(() => { host.home.onHold(host.home.rows.find(r => r.row.mix).row, host.home.rows.find(r => r.row.mix).row.items[0]); const s = [...host.panel.el.querySelectorAll('.f')].map(e => e.textContent).join('|'); host.closePanel(); return s })
	check('en Inicio, la biblioteca no ofrece una ficha que no tiene', menu === 'Mezclar|Quitar de esta fila', menu)
	await page.evaluate(() => { const r = host.home.rows.find(r => r.row.mix).row; host.home.onItem(r, r.items[0]) }); await page.waitForTimeout(500)
	p = await played()
	check('y desde ahí se mezcla entera', p && p.ambient && p.ids.split(',').length === 8, JSON.stringify(p))

	await page.evaluate(() => { host.nav.select(5); host.nav.flush(); host.top.search('strokes') }); await until(() => host.top.rows.length)
	const found = await page.evaluate(() => host.top.rows.map(r => `${r.row.title}: ${r.row.items.map(i => i.name)}`).join('|'))
	check('la búsqueda los encuentra en su grupo', found === 'Shows en vivo: The Strokes - Coachella 2026', found)

	// El orden se recuerda, cada pestaña el suyo
	const sortOf = () => page.evaluate(() => host.top.sort.text)
	const tab = async i => { await page.evaluate(i => { host.nav.select(i); host.nav.flush() }, i); await page.waitForTimeout(200) }
	await tab(3); await page.evaluate(() => { host.top.filters.children[1].onpick(); [...host.panel.el.querySelectorAll('.f')].find(e => e.textContent.includes('Agregado')).onpick() })
	await tab(1)
	check('elegir un orden no cambia el de otra pestaña', await sortOf() === 'sort_name', await sortOf())
	await page.reload(); await until(() => window.host && host.videos && host.home.rows.length)
	await page.evaluate(() => { host.nav.select(3); host.nav.flush() }); await grid()
	check('el orden sigue al reiniciar la app', await sortOf() === 'sort_added' && await pills() === 'Mezclar|Orden: Agregado|Sin ver' && asked[asked.length - 1] === 'grid L1 DateCreated,SortName', asked[asked.length - 1])
	await page.evaluate(() => localStorage.setItem('sorts', '{"Video,MusicVideo":"otro"}')); await tab(1); await tab(3)
	check('un orden que ya no existe vuelve a Nombre', await sortOf() === 'sort_name')
	await tab(5)

	// Cambian las bibliotecas del servidor con la app abierta
	libraries = 2
	await page.evaluate(() => host.home.refresh()); await until(() => host.videos && host.videos.name === 'Videos')
	check('con dos bibliotecas, una sola pestaña Videos', await tabs() === ALL.replace('Shows en vivo', 'Videos'), await tabs())
	libraries = 0
	await page.evaluate(() => host.home.refresh()); await until(() => !host.videos)
	check('sin bibliotecas de videos no hay pestaña, y Buscar sigue abierta', await tabs() === ALL.replace('|Shows en vivo', '') && await page.evaluate(() => host.nav.tabs[host.nav.selected]) === 'tab_search', await tabs())
	libraries = 1
	await page.evaluate(() => host.home.refresh()); await until(() => host.videos)
	check('vuelve a aparecer sin mover la pestaña abierta', await tabs() === ALL && await page.evaluate(() => host.nav.tabs[host.nav.selected]) === 'tab_search', await tabs())
	await page.evaluate(() => { host.nav.select(3); host.nav.flush() }); await grid()
	libraries = 0
	await page.evaluate(() => host.home.refresh()); await until(() => !host.videos)
	check('si desaparece estando abierta, vuelve a Inicio', await page.evaluate(() => host.top === host.home && host.nav.selected === 0))
	const wide = await page.evaluate(() => { host.nav.setVideos('Un nombre de biblioteca larguísimo que no termina nunca'); const r = document.querySelector('.nav').getBoundingClientRect(); return [r.left, r.right] })
	check('un nombre largo se corta y el menú entra', wide[0] > 96 && wide[1] < 1824, wide.join())
} catch (e) { fail(e) }
server.close()
await end()
