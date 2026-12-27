// Recorrido en inglés contra un Jellyfin simulado: ningún texto en español ni una clave cruda. Uso: npm run e2e:english
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { start } from './browser.mjs'
import en from '../src/texts/en.js'
import es from '../src/texts/es.js'

mkdirSync('dist/medios', { recursive: true })
const file = `dist/medios/${process.pid}-english.mp4`
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=navy:s=320x180:r=24:d=60', '-f', 'lavfi', '-i', 'sine=d=60', '-c:v', 'libx264', '-g', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', file])
const video = readFileSync(file)
unlinkSync(file)

const T = 1e7
const base = { ImageTags: {}, UserData: {}, Overview: 'A short overview.', Genres: ['Drama'], CommunityRating: 7.2, CriticRating: 94, RunTimeTicks: 6000 * T, ProductionYear: 2001 }
const film = n => ({ ...base, Id: `m${n}`, Type: 'Movie', Name: `Film ${n}`, BackdropImageTags: ['b'] })
const series = { ...base, Id: 's', Type: 'Series', Name: 'Long show', People: [{ Id: 'p', Name: 'Ann Lee', Role: 'Her' }] }
const episode = (s, n) => ({ ...base, Id: `e${s}x${n}`, Type: 'Episode', Name: `Part ${n}`, ParentIndexNumber: s, IndexNumber: n, SeriesId: 's', SeriesName: series.Name, Chapters: [{ StartPositionTicks: 0 }, { StartPositionTicks: 30 * T }] })
const episodes = [episode(1, 1), episode(1, 2), episode(2, 1), episode(0, 1)]
const started = { ...film(1), UserData: { PlaybackPositionTicks: 1500 * T } }
const season = { ...base, Id: 't2', Type: 'Season', Name: 'Season 2', IndexNumber: 2, SeriesId: 's', SeriesName: series.Name }
const box = { ...base, Id: 'b', Type: 'BoxSet', Name: 'Saga' }
const every = [started, film(2), film(3), series, season, box, ...episodes]
let quick = true, broken = false

const server = createServer(async (q, r) => {
	for (const h of ['Origin', 'Headers', 'Methods']) r.setHeader(`Access-Control-Allow-${h}`, h === 'Headers' ? '*, authorization, content-type' : '*')
	if (q.method === 'OPTIONS') return r.writeHead(204).end()
	for await (const c of q) void c
	const { pathname: p, searchParams: s } = new URL(q.url, 'http://x')
	const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
	const list = Items => json({ Items })
	if (p.includes('/Images/')) { r.setHeader('Content-Type', 'image/svg+xml'); return r.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="54"/>') }
	if (p === '/System/Info/Public') return json({ Id: 'x' })
	if (p === '/QuickConnect/Initiate') return quick ? json({ Code: '123456', Secret: 's' }) : r.writeHead(401).end()
	if (p === '/QuickConnect/Connect') return json({ Authenticated: false })
	if (p === '/Users/AuthenticateByName') return r.writeHead(401).end()
	if (p === '/UserViews') return list([{ Id: 'v', Name: 'TV', CollectionType: 'tvshows' }])
	if (p === '/Items/Latest') return json([season, series])
	if (p === '/UserItems/Resume') return list(s.get('parentId') ? [] : [started])
	if (p === '/Shows/NextUp') return list([episode(1, 1)])
	if (p === '/Shows/s/Episodes') return list(s.get('startItemId') ? episodes.slice(0, 2) : episodes)
	if (p === '/Genres') return list([{ Id: 'g', Name: 'Drama' }])
	if (p === '/Persons') return list(s.get('searchTerm') === 'zzz' ? [] : [{ Id: 'p', Type: 'Person', Name: 'Ann Lee', ImageTags: { Primary: 'x' } }])
	if (p.endsWith('/Similar')) return list([film(3)])
	if (p.startsWith('/MediaSegments')) return list([{ Type: 'Recap', StartTicks: 10 * T, EndTicks: 20 * T }, { Type: 'Preview', StartTicks: 40 * T, EndTicks: 50 * T }])
	if (p.endsWith('/PlaybackInfo')) return json(broken ? { ErrorCode: 'NotAllowed' } : { PlaySessionId: 'x', MediaSources: [{ Id: 'x', Container: 'mp4', SupportsDirectPlay: true, MediaStreams: [{ Index: 0, Type: 'Video' }, { Index: 1, Type: 'Audio', IsDefault: true }, { Index: 2, Type: 'Audio' }, { Index: 3, Type: 'Subtitle', DeliveryMethod: 'External', DeliveryUrl: '/none' }] }] })
	if (p.startsWith('/Videos/')) {
		const [, a, z] = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '') || []
		const from = Number(a || 0), to = z ? Number(z) : video.length - 1
		r.writeHead(a ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(a && { 'Content-Range': `bytes ${from}-${to}/${video.length}` }) })
		return r.end(video.subarray(from, to + 1))
	}
	if (p === '/none') return r.writeHead(404).end()
	if (p === '/Items') {
		if (s.get('searchTerm')) return list(s.get('searchTerm') === 'zzz' ? [] : [film(2), series, box, episode(1, 1)])
		if (s.get('ids')) return list([series])
		if (s.get('filters') === 'IsUnplayed') return list([])
		if (s.get('parentId')) return list([film(2)])
		const types = (s.get('includeItemTypes') || '').split(',')
		return list(every.filter(i => types.includes(i.Type)))
	}
	const one = every.find(i => p === `/Items/${i.Id}`)
	return one ? json(one) : json({})
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))

const { page, key, shot, until, check, expected, fail, end } = await start('english', { server: `http://127.0.0.1:${server.address().port}`, token: 't', user: 'u', mixes: ['s'] }, 'en-US')
expected.push('401', '404', 'No se pudo abrir') // la última es del registro, no de la pantalla

// Lo que delata al español: los textos de es.js que no existen en inglés, sus letras propias y las claves sin traducir
const pattern = s => {
	// En "T{0}" o "{0} %" el dato es un número: si valiera cualquier cosa, "Track 3" parecería español
	const slot = s.replace(/\{\d\}/g, '').replace(/[^a-záéíóúñ]/gi, '').length < 3 ? '\\d+' : '.*'
	return new RegExp(`^(✓ {2})?${s.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, slot)}$`)
}
const spanish = Object.values(es).filter(v => !Object.values(en).includes(v)).map(pattern)
const texts = () => page.evaluate(() => {
	const out = []
	const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
	while (walk.nextNode()) if (walk.currentNode.parentNode.tagName !== 'SCRIPT') out.push(walk.currentNode.textContent)
	for (const e of document.querySelectorAll('[aria-label], [placeholder]')) out.push(e.getAttribute('aria-label') || e.getAttribute('placeholder'))
	return [...new Set(out.map(s => s.trim()).filter(Boolean))]
})
const bad = s => s in en || /\{\d\}|undefined|\bnull\b|NaN|[áéíóúñ¿¡]|\d,\d/i.test(s) || spanish.some(r => r.test(s))
const seen = new Set()
/** Todo lo que hay en pantalla está en inglés, y está lo que se espera. */
async function clean(where, ...wanted) {
	const all = await texts()
	for (const s of all) seen.add(s)
	const wrong = all.filter(bad), missing = wanted.filter(w => !all.includes(w))
	check(where, !wrong.length && !missing.length, `en español o sin traducir: ${JSON.stringify(wrong)}; falta: ${JSON.stringify(missing)}; hay: ${JSON.stringify(all)}`)
}
const pick = async label => { const ok = await page.evaluate(l => { const o = [...document.querySelectorAll('.option')].find(e => e.textContent === l); if (o) o.onpick(); return !!o }, label); if (!ok) throw new Error(`no está la opción ${label}`) }
const press = async label => { await page.evaluate(() => host.player.show()); await page.evaluate(l => [...document.querySelectorAll('.controls .pill')].find(e => (e.getAttribute('aria-label') || e.textContent) === l).onpick(), label) }
const tab = async i => { await page.evaluate(i => { host.nav.select(i); host.nav.flush(); host.top.focusContent() }, i); await page.waitForTimeout(400) }
const open = async (id, type) => { await page.evaluate(i => host.open(i), { id, type, name: '', genres: [], badges: [], people: [], positionMs: 0 }); await until(() => host.top.rows.length); await page.waitForTimeout(150) }
const back = () => page.evaluate(() => host.back())

try {
	check('el detector reconoce el español y las claves', ['Inicio', 'Quedan 1 h', '✓  Temporizador', 'Más', 'tab_home', '7,2', '94 %', 'T4 E2', 'S{0}'].every(bad) && !['Home', '1 h left', 'S1 E2', 'Film 1', 'Track 3', 'Normal'].some(bad))
	await until(() => window.host && host.home && host.home.rows.length)
	check('html lang', await page.evaluate(() => document.documentElement.lang) === 'en')
	await page.evaluate(() => host.home.go(0)); await page.waitForTimeout(300)
	await clean('Inicio', 'Home', 'Movies', 'Shows', 'Collections', 'Search', 'Settings', 'Continue watching', 'Play in the background', 'Recently added in TV', 'S2 · Long show', '1 h 15 min left', 'Critics score')
	const meta = await page.evaluate(() => document.querySelector('.carousel .meta').textContent)
	check('números con punto', meta.includes('★ 7.2') && meta.includes('94%') && !meta.includes('94 %'), meta)
	await shot('1-home')
	await page.evaluate(() => { const r = host.home.rows.find(r => r.row.mix); host.home.onHold(r.row, r.row.items[0]) })
	await clean('menú de la fila de fondo', 'Shuffle', 'View details', 'Remove from this row'); await back()

	// Fichas
	await open('s', 'Series')
	await clean('serie', 'Play S1 E1', 'Shuffle', 'Mark as watched', 'Favorite', 'Season 1', 'Season 2', 'Specials', 'Cast and crew', 'More like this', 'Series')
	const edge = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(host.top.row('season').cards.get(0).querySelector('.label')); return r.getBoundingClientRect().left })
	check('la primera temporada, alineada con el margen', Math.abs(edge - 96) <= 1.5, String(edge))
	await key('ArrowRight', 1, 300); await shot('2-series'); await back()
	await open('m1', 'Movie'); await clean('película empezada', 'Resume · 1 h 15 min left', 'From the beginning'); await back()
	await open('e1x1', 'Episode'); await clean('episodio', 'Go to series'); await back()
	await page.evaluate(() => host.open({ id: 'b', type: 'BoxSet', name: 'Saga', genres: [], badges: [], people: [] })); await until(() => host.top.rows.length); await clean('colección', 'In this collection'); await back()
	await page.evaluate(() => host.open({ id: 'p', type: 'Person', name: 'Ann Lee', genres: [], badges: [], people: [] })); await until(() => host.top.rows.length); await clean('persona', 'In your library'); await back()

	// Grilla y búsqueda
	await tab(1); await until(() => document.querySelector('.grid .card'))
	await clean('películas', 'Sort: Name', 'Genre', 'Unwatched')
	await page.evaluate(() => host.top.filters.children[0].onpick()); await clean('orden', 'Sort by', 'Date added', 'Release date', 'Rotten Tomatoes', 'Audience rating', 'Random'); await back()
	await page.evaluate(() => host.top.filters.children[1].onpick()); await clean('géneros', 'All', 'Drama'); await back()
	await page.evaluate(() => host.top.filters.children[2].onpick()); await until(() => document.querySelector('.nothing').textContent)
	await clean('sin resultados en la grilla', 'Nothing matches those filters', '✓  Unwatched')
	await tab(4); await clean('buscar', 'Movies, shows, episodes or people')
	await page.evaluate(() => host.top.search('film')); await until(() => host.top.rows.length === 5); await clean('resultados', 'Episodes', 'People')
	await page.evaluate(() => host.top.search('zzz')); await until(() => document.querySelector('.message').textContent); await clean('búsqueda vacía', 'No results for “zzz”')

	// Ajustes, con todas sus opciones
	await tab(5); await clean('ajustes', 'Playback', 'Default subtitles', 'Account', 'Sign out', 'Version', '30 s'); await shot('3-settings')
	const count = await page.evaluate(() => host.top.rows.length)
	for (let i = 0; i < count; i++) if (await page.evaluate(i => { host.top.rows[i].onpick && host.top.rows[i].onpick(); return !!document.querySelector('.panel') }, i)) {
		if (!i) check('idiomas de subtítulos, en orden', (await page.evaluate(() => [...document.querySelectorAll('.option')].map(e => e.textContent).join())) === 'Off,English,Latin American Spanish,Spanish,Portuguese,French,Italian,German,Japanese,Korean')
		await clean(`ajustes: ${await page.textContent('.panel-title')}`); await back()
	}

	// Reproductor
	await tab(0)
	await page.evaluate(() => host.play({ id: 'e1x1', type: 'Episode', positionMs: 0 }))
	check('reproduce', await until(() => { const v = document.querySelector('video'); return v && v.currentTime > .3 && host.player.next }))
	await page.evaluate(() => host.player.show())
	await clean('controles', 'Subtitles', 'Audio', 'Chapters', 'Next episode', 'More options', 'Long show  ·  S1 E1'); await shot('4-player')
	await press('Subtitles'); await clean('subtítulos', 'Off', 'Track 3'); await pick('Track 3')
	await until(() => /subtitle/.test((document.querySelector('.toast.show') || {}).textContent)); await clean('aviso de subtítulo', 'That subtitle isn’t available')
	await press('Audio'); await clean('audio', 'Track 1', 'Track 2'); await back()
	await press('Chapters'); await clean('capítulos', '0:00   Chapter 1', '0:30   Chapter 2'); await back()
	for (const [name, ...wanted] of [['Speed', '0.5×', '1.25×', 'Normal'], ['Quality', en.quality_max, '40 Mbps'], ['Picture', 'Original', 'Fill and crop', 'Stretch'], ['Sync subtitles', 'Subtitles: no offset', 'Show 0.5 s earlier', 'Reset']]) {
		await press('More options'); if (name === 'Speed') await clean('más opciones', 'From the beginning', 'Sleep timer')
		await pick(name); await clean(name, ...wanted)
		if (name === 'Sync subtitles') { await pick('Show 0.5 s earlier'); await clean('corrección', 'Subtitles: −0.5 s') }
		await back()
	}
	await press('More options'); await pick('Sleep timer'); await clean('temporizador', 'When this ends', '30 minutes')
	await pick('30 minutes'); await page.evaluate(() => host.player.show()); await clean('aviso del temporizador', 'The video will stop. The TV stays on.', '✓  Sleep timer')
	for (const [s, label] of [[12, 'Skip recap'], [42, 'Skip preview']]) {
		await page.evaluate(s => { host.player.hide(); document.querySelector('video').currentTime = s }, s)
		await until(l => document.querySelector('.skip:not(.hidden)') && document.querySelector('.skip').textContent === l, label); await clean(label, label)
	}
	await page.evaluate(() => { host.player.warned = false; host.player.sleepAt = performance.now() + 50000 })
	await until(() => /minute$/.test(document.querySelector('.toast').textContent)); await clean('último minuto', 'The sleep timer ends in one minute')
	await page.evaluate(() => host.player.close()); broken = true
	await page.evaluate(() => host.play({ id: 'm2', type: 'Movie', positionMs: 0 })); await until(() => /play this/.test(document.querySelector('.toast').textContent))
	await clean('error al reproducir', 'Couldn’t play this: the server answered NotAllowed')

	// Ingreso
	await page.evaluate(() => host.sessionExpired()); await until(() => document.querySelector('.login-code').textContent === '123456')
	await clean('Quick Connect', 'Use password', 'Change server', en.quick_connect_help); await shot('5-sign-in')
	await key('Enter'); await clean('contraseña', 'Sign in', 'Username', 'Password', 'Use Quick Connect')
	await key('Enter'); await page.keyboard.type('ann'); await key('Enter', 2)
	await until(() => /Wrong/.test(document.querySelector('.login-help').textContent)); await clean('contraseña incorrecta', 'Wrong username or password.')
	quick = false; await back(); await until(() => /turned off/.test(document.querySelector('.login-help').textContent)); await clean('sin Quick Connect', en.quick_connect_off)
	await back(); await clean('servidor', 'Your Jellyfin server', 'Connect', en.server_help)
	await page.evaluate(() => { host.login.address.value = '127.0.0.1:9'; host.login.connect() }); expected.push('ERR_UNSAFE_PORT', 'ERR_CONNECTION_REFUSED')
	await until(() => /found/.test(document.querySelector('.login-help').textContent)); await clean('servidor equivocado', 'No Jellyfin server found at 127.0.0.1:9.')

	const never = Object.entries(en).filter(([, v]) => ![...seen].some(s => pattern(v).test(s))).map(([k]) => k)
	console.log(`  · se vieron ${Object.keys(en).length - never.length} de ${Object.keys(en).length} textos; no: ${never.join(', ')}`)
} catch (e) { fail(e) }
server.close()
await end()
