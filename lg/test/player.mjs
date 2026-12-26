// Reproductor contra un Jellyfin simulado, con casos que la demo no tiene. Uso: npm run e2e:player
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { start } from './browser.mjs'

mkdirSync('dist/medios', { recursive: true })
const make = (file, color, ...audio) => {
	const out = `dist/medios/${file}`
	if (existsSync(out)) return readFileSync(out)
	// Las dos pruebas del reproductor pueden correr a la vez: cada una arma su archivo y lo renombra entero
	const own = `dist/medios/${process.pid}-${file}`
	execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=24:d=120`,
		...audio.flatMap(f => ['-f', 'lavfi', '-i', `sine=f=${f}:d=120`]), ...[0, ...audio.map((_, i) => i + 1)].flatMap(n => ['-map', String(n)]),
		'-c:v', 'libx264', '-g', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', own])
	renameSync(own, out)
	return readFileSync(out)
}
const files = { direct: make('direct.mp4', 'navy', 300, 600), remux: make('remux.mp4', 'darkgreen', 600), white: make('claro.mp4', 'white', 300) }
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:02:00.000\n<i>Hola</i> desde VTT\n\n00:00:50.000 --> 00:01:10.000\n—¿Y si nos quedamos hasta mañana?\n—Mañana es un día larguísimo, Ágata.\n\n00:02:05.000 --> 00:02:06.000\nfin\n'
const ASS = '[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:02:00.00,D,,0,0,0,,{\\b1}Texto, con coma\n'
const tile = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x180', '-frames:v', '1', '-f', 'mjpeg', '-'])
const ticks = s => s * 1e7
const ep = n => ({ Id: `e${n}`, Type: 'Episode', Name: `Capítulo ${n}`, SeriesId: 's', SeriesName: 'Serie', ParentIndexNumber: 1, IndexNumber: n, RunTimeTicks: ticks(120), UserData: {},
	Chapters: [{ Name: 'Uno', StartPositionTicks: 0 }, { Name: 'Dos', StartPositionTicks: ticks(60) }] })
const reports = []
const infos = []
const broken = new Set(['roto'])
const sub = (Index, Codec, Language, DeliveryMethod = 'External') => ({ Index, Type: 'Subtitle', Codec, Language, DisplayTitle: `${Language} ${Codec}`, DeliveryMethod, DeliveryUrl: DeliveryMethod === 'External' ? `/subs/${Codec}` : undefined })

// Pistas de audio y subtítulos por video: [idioma, título, forzada]; la primera de audio es la del archivo
const TRACKS = {
	varias1: [[['eng', 'English'], ['spa', 'Castellano'], ['spa', 'Latino 5.1']], [['spa', 'Latino', true], ['spa', 'Español (España)'], ['spa', 'Español (Latinoamérica)']]],
	varias2: [[['eng', 'English'], ['es-ES', 'Español ES'], ['es-MX', 'Español MX']], [['spa', 'Castellano'], ['spa', 'Español LA']]],
	castellano: [[['eng', 'English'], ['spa', 'Castellano']], [['eng', 'English'], ['spa', 'Español (España)']]],
	ajeno: [[['eng', 'English'], ['por', 'Português']], [['eng', 'English']]],
}
const LONG = 'Un renglón de subtítulo tan ancho como permite'
const cue = (lines, settings = '') => `00:00:00.000 --> 00:02:00.000${settings}\n${Array(lines).fill(LONG).join('\n')}\n\n`
const dialogue = (style, text) => `Dialogue: 0,0:00:00.00,0:02:00.00,D,,0,0,0,,{${style}}${text}\n`
const FILES = {
	r1: `WEBVTT\n\n${cue(1)}`, r2: `WEBVTT\n\n${cue(2)}`, r3: `WEBVTT\n\n${cue(3)}`,
	line: `WEBVTT\n\n${cue(1, ' line:5%')}${cue(2, ' line:85% align:center')}`,
	pos: `[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${dialogue('\\an8', LONG)}${dialogue('\\an2\\pos(960,1070)', `${LONG}\\N${LONG}`)}`,
}
TRACKS.largo = [[['eng', 'English']], Object.keys(FILES).map(f => ['spa', f, false, f])]
/** Título que no entra en un renglón, con intro y miniaturas. */
const LARGO = { ...ep(9), Id: 'largo', Name: 'Un título larguísimo que no entra ni a palos en un solo renglón de la pantalla, por más ancha que sea la tele', SeriesName: 'Una serie',
	Trickplay: { x: { 320: { Width: 320, Height: 180, TileWidth: 1, TileHeight: 1, Interval: 10000 } } } }
const streams = ([audio, subs]) => [{ Index: 0, Type: 'Video', Codec: 'h264' },
	...audio.map(([Language, DisplayTitle], i) => ({ Index: i + 1, Type: 'Audio', Language, DisplayTitle, IsDefault: !i })),
	...subs.map(([Language, DisplayTitle, IsForced, file = 'vtt'], i) => ({ Index: audio.length + i + 1, Type: 'Subtitle', Codec: 'vtt', Language, DisplayTitle, IsForced, DeliveryMethod: 'External', DeliveryUrl: `/subs/${file}` }))]

const server = createServer(async (q, r) => {
	r.setHeader('Access-Control-Allow-Origin', '*')
	r.setHeader('Access-Control-Allow-Headers', '*, authorization, content-type')
	r.setHeader('Access-Control-Allow-Methods', '*')
	if (q.method === 'OPTIONS') return r.writeHead(204).end()
	let body = ''
	for await (const c of q) body += c
	const { pathname: p, searchParams } = new URL(q.url, 'http://x')
	const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
	const list = Items => json({ Items })
	if (p === '/Items' && searchParams.get('ids')) return list(searchParams.get('ids').split(',').reverse().map(i => ({ Id: i, Type: i === 's' ? 'Series' : 'BoxSet', Name: `Mezcla ${i}` })))
	const id = (/\/(?:Items|Videos|MediaSegments)\/([^/]+)/.exec(p) || [])[1]
	if (p.startsWith('/Sessions/Playing')) { reports.push([p.slice(17), JSON.parse(body || '{}')]); return r.writeHead(204).end() }
	if (p === '/Videos/ActiveEncodings') { reports.push(['encoding', {}]); return r.writeHead(204).end() }
	if (p.endsWith('/PlaybackInfo')) {
		const b = JSON.parse(body)
		// Como el servidor real: un archivo que no existe no devuelve nada, y sin decir cuál es se ignoran las pistas pedidas
		// y usa las del usuario, acá los subtítulos de imagen
		const file = id === 'versiones' ? 'archivo' : id
		if (b.MediaSourceId && b.MediaSourceId !== file) return json({ MediaSources: [], ErrorCode: 'NoCompatibleStream' })
		if (!b.MediaSourceId) Object.assign(b, { AudioStreamIndex: undefined, SubtitleStreamIndex: 5 })
		infos.push({ id, source: b.MediaSourceId, direct: b.EnableDirectPlay, copy: b.AllowVideoStreamCopy, audio: b.AudioStreamIndex, sub: b.SubtitleStreamIndex })
		return json({ PlaySessionId: `ps${infos.length}`, MediaSources: [{ Id: file, Container: 'mp4', ETag: 't', SupportsDirectPlay: b.EnableDirectPlay && b.SubtitleStreamIndex !== 5, SupportsDirectStream: b.AllowVideoStreamCopy, DefaultAudioStreamIndex: 1,
			TranscodingUrl: `/Videos/${id}/remux.mp4?ApiKey=x`, MediaStreams: TRACKS[id] ? streams(TRACKS[id]) : [{ Index: 0, Type: 'Video', Codec: 'h264' }, { Index: 1, Type: 'Audio', Language: 'eng', DisplayTitle: 'Inglés', IsDefault: true }, { Index: 2, Type: 'Audio', Language: 'spa', DisplayTitle: 'Español' },
				sub(3, 'vtt', 'spa'), sub(4, 'ass', 'eng'), sub(5, 'pgssub', 'spa', 'Encode')] }] })
	}
	if (p.includes('/Trickplay/')) { r.setHeader('Content-Type', 'image/jpeg'); return r.end(tile) }
	if (p.startsWith('/Videos/')) {
		if (broken.has(id)) { r.setHeader('Content-Type', 'video/mp4'); return r.end('esto no es un video') }
		const f = id === 'claro' ? files.white : p.includes('remux') ? files.remux : files.direct
		const [, a, z] = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '') || []
		const from = Number(a || 0), to = z ? Number(z) : f.length - 1
		r.writeHead(a ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(a && { 'Content-Range': `bytes ${from}-${to}/${f.length}` }) })
		return r.end(f.subarray(from, to + 1))
	}
	if (FILES[p.slice(6)]) return r.end(FILES[p.slice(6)])
	if (p === '/subs/vtt') return r.end(VTT)
	if (p === '/subs/ass') return r.end(ASS)
	if (p.startsWith('/MediaSegments')) return list(id === 'e1' || id === 'largo' ? [{ Type: 'Intro', StartTicks: ticks(20), EndTicks: ticks(40) }, { Type: 'Outro', StartTicks: ticks(100), EndTicks: ticks(118) }] : [])
	if (p === '/Shows/s/Episodes') return list([ep(1), ep(2)].slice(searchParams.get('startItemId') === 'e2' ? 1 : 0))
	if (p === '/UserViews' || /Resume|NextUp|Similar|^\/Items$/.test(p)) return list([])
	if (id === 'largo') return json(LARGO)
	if (id) return json(id[0] === 'e' ? ep(Number(id.slice(1))) : { ...ep(9), Id: id, Type: 'Movie', Name: id })
	json({})
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))

const ambient = process.env.SUITE === 'ambient'
const t = await start(ambient ? 'fondo' : process.env.SUITE || 'player', { server: `http://127.0.0.1:${server.address().port}`, token: 't', user: 'u', ...(ambient && { mixes: ['s', 'c1'] }) })
const { page, key, shot, until, check, expected } = t
expected.push('Error de reproducción')
const play = (item, o) => page.evaluate(([i, o]) => host.play(i, o), [{ type: 'Episode', positionMs: 0, ...item }, o])
const state = () => page.evaluate(() => { const v = document.querySelector('video'); return v ? { t: v.currentTime, src: v.src } : {} })
const at = s => page.evaluate(s => { document.querySelector('video').currentTime = s }, s)
const running = s => until(s => { const v = document.querySelector('video'); return v && !v.paused && v.currentTime > s && host.player.pending == null }, s)
const option = (title, label) => page.evaluate(async ([title, label]) => {
	const find = (sel, text) => [...document.querySelectorAll(sel)].find(e => e.textContent === text)
	if (title) { host.player.show(); find('.controls .pill', title).onpick() }
	find('.option', label).onpick()
}, [title, label])

async function ambientSuite() {
	const names = () => page.evaluate(() => host.home.rows.filter(r => r.row.mix).map(r => r.row.items.map(i => i.id).join())[0])
	const subs = () => page.evaluate(() => document.querySelector('.subs').textContent)
	const panel = () => page.evaluate(() => (document.querySelector('.panel-title') || {}).textContent)
	const inPlayer = () => page.evaluate(() => { const f = document.querySelector('.on'); return !!f && !!f.closest('.player') })

	check('fila de mezclas en el orden guardado', await until(() => host.home.rows.some(r => r.row.mix)) && await names() === 's,c1', await names())
	check('arranca con el foco en el contenido, no en las pestañas', await until(() => document.querySelector('.card.on')))
	await shot('1-fila')
	await key('ArrowRight')
	await page.keyboard.down('Enter'); await page.waitForTimeout(750); await page.keyboard.up('Enter')
	check('OK mantenido abre el menú', await panel() === 'Mezcla c1', await panel())
	await shot('2-menu')
	await key('ArrowDown', 2); await key('Enter')
	check('Quitar de esta fila', await until(() => host.home.rows[0].row.items.length === 1) && await page.evaluate(() => localStorage.getItem('mixes')) === '["s"]')
	check('el foco sigue en la fila', await until(() => document.querySelector('.card.on')))

	await key('Enter')
	check('OK mezcla directo', await running(.3) && await page.evaluate(() => host.player.ambient))
	await page.evaluate(() => host.player.show())
	await page.evaluate(() => { host.home.setRows([...host.home.rows.map(r => r.row), { title: 'Otra', style: 'poster', items: [] }]) })
	check('Inicio tapado no roba el foco', await inPlayer())
	await option('Temporizador', '30 minutos')
	check('avisa que la tele queda encendida', /La tele queda encendida/.test(await page.textContent('.toast')))
	check('botón con tilde', await page.evaluate(() => [...document.querySelectorAll('.controls .pill')].some(e => e.textContent === '✓  Temporizador')))
	await page.evaluate(() => { host.player.sleepAt = performance.now() + 59000 }); await page.waitForTimeout(400)
	check('avisa un minuto antes', /termina en un minuto/.test(await page.textContent('.toast')))
	await page.evaluate(() => { host.player.sleepAt = performance.now() + 9000 }); await page.waitForTimeout(400)
	await page.evaluate(() => host.player.playNext()); await running(.2)
	const low = await page.evaluate(() => document.querySelector('video').volume)
	check('baja el volumen y sobrevive al cambio de episodio', low > .1 && low < .5, String(low))
	await page.evaluate(() => { host.player.sleepAt = performance.now() + 200 })
	check('al cumplirse sale del reproductor', await until(() => !document.querySelector('video') && !host.player))
	check('la mezcla queda primera y el foco vuelve a Inicio', await until(() => { const f = document.querySelector('.on'); return f && !f.closest('.player') }) && await names() === 's')

	await play({ id: 'e1' }); await running(.3)
	await page.evaluate(() => host.player.more()); await option(null, 'Temporizador'); await option(null, 'Al terminar este')
	await until(() => host.player.next)
	await at(119)
	check('"Al terminar este" no pasa al siguiente', await until(() => !host.player) && !infos.some(i => i.id === 'e2' && infos.indexOf(i) > infos.map(x => x.id).lastIndexOf('e1')))

	await play({ id: 'e1' }); await running(1.2)
	await page.evaluate(() => host.player.more())
	check('sin subtítulos no ofrece sincronizar', !(await page.evaluate(() => [...document.querySelectorAll('.option')].some(e => /Sincronizar/.test(e.textContent)))))
	await key('Escape')
	await option('Subtítulos', 'spa vtt'); await until(() => document.querySelector('.subs').textContent)
	await page.evaluate(() => { host.player.video.pause(); host.player.video.currentTime = 1.3 }); await page.waitForTimeout(500)
	check('en pausa se ve la línea', /Hola/.test(await subs()))
	await page.evaluate(() => host.player.more()); await option(null, 'Sincronizar subtítulos')
	check('panel sin corrección', await panel() === 'Subtítulos: sin corrección', await panel())
	await key('ArrowDown'); await key('Enter')
	check('0,5 s después: queda abierto, muestra el valor y conserva la opción', await panel() === 'Subtítulos: +0,5 s' && await t.on() === 'Mostrar 0,5 s después', await panel())
	check('en pausa la línea desaparece', await subs() === '', await subs())
	await shot('3-sincronizar')
	await key('ArrowDown', 3); await key('Enter')
	check('en pausa, volver a cero trae la línea', await panel() === 'Subtítulos: sin corrección' && /Hola/.test(await subs()), await subs())
	await option(null, 'Mostrar 0,1 s antes')
	check('0,1 s antes', await panel() === 'Subtítulos: −0,1 s', await panel())
	await key('Escape')
	await page.evaluate(() => host.player.playNext()); await until(() => host.player.item && host.player.item.id === 'e2')
	check('se reinicia al cambiar de video', await page.evaluate(() => host.player.shift === 0))
	await page.evaluate(() => host.sessionExpired())
	check('cerrar sesión borra las mezclas', await page.evaluate(() => localStorage.getItem('mixes')) === null)
}

/** Idioma de los subtítulos y pistas elegidas a mano, con varias en español. */
async function languageSuite() {
	const now = () => page.evaluate(() => { const { audioIndex, subtitleIndex, stream } = host.player; const name = (list, i) => (list.find(t => t.index === i) || { title: null }).title; return [name(stream.audio, audioIndex ?? stream.defaultAudio), name(stream.subtitles, subtitleIndex)].join(' / ') })
	const settled = id => until(id => host.player && host.player.item && host.player.item.id === id && host.player.reporting && host.player.video.currentTime > .2, id)
	const open = async (id, o) => { await page.evaluate(() => host.closePlayer()); infos.length = 0; await play({ id, type: 'Movie' }, o); await settled(id); return now() }
	const next = async id => { await page.evaluate(id => { host.player.queue = [host.player.item.id, id]; host.player.index = 0; host.player.playNext() }, id); await settled(id); return now() }
	const prefer = subs => page.evaluate(s => localStorage.setItem('subtitleLanguage', JSON.stringify(s)), subs)
	let got = await open('varias1')
	check('sin elegir idioma: el audio del archivo y sin subtítulos', got === 'English / ' && infos.length === 1, `${got} ${JSON.stringify(infos)}`)
	await prefer('es-419')
	got = await open('varias1')
	check('español latino: los subtítulos completos, no los forzados, y el audio del archivo', got === 'English / Español (Latinoamérica)' && infos.length === 1, `${got} ${JSON.stringify(infos)}`)
	got = await open('castellano')
	check('sin subtítulos latinos usa los de España', got === 'English / Español (España)', got)
	got = await open('ajeno')
	check('sin español no pone ninguno', got === 'English / ', got)
	await open('varias1'); await option('Audio', 'Latino 5.1'); await until(() => host.player.audioIndex === 3 && host.player.reporting)
	got = await next('varias2')
	check('el audio elegido a mano sigue en el próximo, con su región', got === 'Español MX / Español LA' && infos[infos.length - 1].audio === 3, `${got} ${JSON.stringify(infos)}`)
	await option('Subtítulos', 'Castellano')
	got = await next('varias1')
	check('los subtítulos elegidos a mano también', got === 'Latino 5.1 / Español (España)', got)
	await option('Subtítulos', 'No')
	got = await next('varias2')
	check('apagarlos a mano también', got === 'Español MX / ', got)
	check('elegir a mano no cambia Ajustes', await page.evaluate(() => localStorage.getItem('subtitleLanguage')) === '"es-419"')
	got = await open('varias1', { shuffle: true })
	check('en mezclas: el audio del archivo y sin subtítulos', got === 'English / ' && await page.evaluate(() => host.player.ambient), got)
	await page.evaluate(() => host.closePlayer()); await prefer('')

	await page.evaluate(() => { host.nav.select(5); host.nav.flush(); host.top.focusContent() })
	check('Ajustes: la primera fila son los subtítulos', await t.on() === 'Subtítulos al empezarApagados' && !(await page.textContent('.settings')).includes('Idioma del audio'), await t.on())
	await key('Enter')
	const options = await page.evaluate(() => [...document.querySelectorAll('.option')].map(e => e.textContent).join())
	check('sus opciones', options === 'Apagados,Inglés,Español latino,Español,Portugués,Francés,Italiano,Alemán,Japonés,Coreano', options)
	await key('ArrowDown', 2); await key('Enter')
	check('se guarda es-419 y se ve en la fila', await t.on() === 'Subtítulos al empezarEspañol latino' && await page.evaluate(() => localStorage.getItem('subtitleLanguage')) === '"es-419"', await t.on())
	await shot('7-idioma')
}

/** Dónde quedan los subtítulos con cada cosa que puede haber en pantalla. */
async function subtitleSuite() {
	const look = () => page.evaluate(() => {
		const rect = e => { const { left, top, right, bottom } = e.getBoundingClientRect(); return { left, top, right, bottom } }
		const seen = s => { const e = document.querySelector(s); return e && getComputedStyle(e).display !== 'none' ? rect(e) : null }
		const lines = [].concat(...[...document.querySelectorAll('.subs p')].map(p => { const r = document.createRange(); r.selectNodeContents(p); return [...r.getClientRects()].filter(b => b.width).map(({ left, top, right, bottom }) => ({ left, top, right, bottom })) }))
		return { lines, shown: getComputedStyle(document.querySelector('.subs')).visibility === 'visible', names: seen('.names'), title: seen('.names .name'), timeline: seen('.timeline'), skip: seen('.skip'), panel: seen('.panel'), preview: seen('.preview') }
	})
	const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
	/** Vacío si todos los renglones se ven enteros y no tocan nada. */
	const trouble = o => {
		const out = o.lines.length && o.shown ? [] : ['no se ven']
		for (const l of o.lines) {
			if (l.left < 0 || l.top < 0 || l.right > 1920 || l.bottom > 1080) out.push('fuera de pantalla')
			for (const k of ['names', 'timeline', 'skip', 'panel', 'preview']) if (o[k] && hits(l, o[k])) out.push(`pisa ${k}`)
		}
		for (let i = 1; i < o.lines.length; i++) if (o.lines[i].top < o.lines[i - 1].top + 20) out.push('renglones encimados')
		return [...new Set(out)]
	}
	/** Blancos puros del último renglón: si algo lo tapa o lo sombrea, bajan. */
	const whites = async () => {
		const l = (await look()).lines.pop()
		const png = (await page.screenshot({ clip: { x: l.left, y: l.top, width: l.right - l.left, height: l.bottom - l.top } })).toString('base64')
		return page.evaluate(async png => {
			const img = new Image()
			img.src = `data:image/png;base64,${png}`
			await img.decode()
			const c = document.createElement('canvas')
			c.width = img.width; c.height = img.height
			const g = c.getContext('2d')
			g.drawImage(img, 0, 0)
			const d = g.getImageData(0, 0, c.width, c.height).data
			let n = 0
			for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) n++
			return n
		}, png)
	}
	const pick = async name => { await page.evaluate(n => host.player.setSubtitle(host.player.stream.subtitles.find(t => t.title === n)), name); await until(() => document.querySelector('.subs p')) }

	for (const [size, scale] of [['Normal', 1], ['Muy grande', 1.5]]) {
		await page.evaluate(s => { host.closePlayer(); localStorage.setItem('subtitleSize', s) }, scale)
		await play({ id: 'largo' }); await running(.3); await page.evaluate(() => { host.player.video.pause() })
		for (const [name, what] of [['r1', '1 renglón'], ['r2', '2 renglones'], ['r3', '3 renglones'], ['line', 'VTT con line:'], ['pos', 'ASS con posición']]) {
			await pick(name)
			const bad = []
			const note = async (where, extra) => { const o = await look(); for (const x of [...trouble(o), ...(extra ? extra(o) : [])]) bad.push(`${where}: ${x}`) }
			await page.evaluate(() => { host.player.hide() }); await page.waitForTimeout(50)
			await note('solo')
			const plain = await whites()
			await page.evaluate(() => host.player.show()); await page.waitForTimeout(350)
			await note('controles', o => {
				const air = o.names.top - Math.max(...o.lines.map(l => l.bottom))
				return [...(air < 20 ? [`aire ${air}`] : []), ...(o.title.bottom - o.title.top > 64 ? ['título en dos renglones'] : [])]
			})
			const over = await whites()
			if (over < plain * .97) bad.push(`controles: apagados ${over}/${plain}`)
			if (name === 'r3') await shot(`${scale === 1 ? 1 : 2}-controles`)
			await page.evaluate(() => host.player.more())
			await note('panel', o => (o.panel ? [] : ['sin panel']))
			if (name === 'r2' && scale > 1) await shot('3-panel')
			await page.evaluate(() => { host.player.closePanel(); host.player.hide(); host.player.video.currentTime = 25 })
			await until(() => document.querySelector('.skip:not(.hidden)'))
			await note('saltar intro', o => (o.skip ? [] : ['sin botón']))
			if (name === 'r3' && scale > 1) await shot('4-saltar-intro')
			await page.evaluate(() => { host.player.video.currentTime = 1 })
			await until(() => document.querySelector('.skip.hidden'))
			check(`${size}, ${what}: enteros con controles, panel y saltar intro`, !bad.length, bad.join('; '))
		}
	}
	await pick('r3'); await page.evaluate(() => { host.player.show() })
	await page.waitForTimeout(350)
	const placed = (await look()).lines[2].bottom
	await page.evaluate(() => host.player.scrubBy(30000, 0))
	check('con la miniatura se ocultan', await until(() => getComputedStyle(document.querySelector('.preview')).display === 'block' && getComputedStyle(document.querySelector('.subs')).visibility === 'hidden', null, 3000))
	await page.screenshot({ path: 'dist/capturas/subtitulos-5-miniatura.png' })
	check('al soltar vuelven a su lugar', await until(() => host.player.scrub == null && getComputedStyle(document.querySelector('.subs')).visibility === 'visible', null, 3000) && (await look()).lines[2].bottom === placed)
	await page.evaluate(() => { host.player.item.trickplay = null; host.player.scrubBy(30000, 0) })
	check('sin miniaturas siguen a la vista', !trouble(await look()).length, trouble(await look()).join())
}

async function playerSuite() {
	await play({ id: 'e1' })
	check('arranca directo', await running(.5) && /stream\.mp4/.test((await state()).src))
	check('avisa el comienzo', reports.some(([e, b]) => e === '' && b.ItemId === 'e1'))
	await option('Subtítulos', 'spa vtt')
	check('subtítulo VTT', await until(() => document.querySelector('.subs').innerHTML.includes('<i>Hola</i> desde VTT')))
	await page.waitForTimeout(200); await shot('1-vtt')
	await key('ArrowDown', 2); await key('Enter'); await key('ArrowDown'); await key('Enter')
	check('con el control: Subtítulos → siguiente opción → OK', await page.evaluate(() => !host.player.panel && host.player.subtitleIndex === 4), String(await page.evaluate(() => host.player.subtitleIndex)))
	await option('Subtítulos', 'No'); await option('Subtítulos', 'eng ass')
	check('subtítulo ASS', await until(() => document.querySelector('.subs').textContent === 'Texto, con coma'))
	const spot = () => page.evaluate(() => {
		const [first, more] = [document.querySelector('.controls .buttons').firstChild, document.querySelector('.controls .more')].map(e => e.getBoundingClientRect())
		return { right: Math.round(more.right), left: Math.round(first.left), w: more.width, h: more.height, label: document.querySelector('.more').getAttribute('aria-label'), text: [...document.querySelectorAll('.controls .pill')].map(e => e.textContent) }
	})
	await page.evaluate(() => host.player.show())
	const row = await spot()
	check('tres puntitos: redondo, a la derecha, con etiqueta y sin "Más"', row.right === 1824 && row.left === 96 && row.w === row.h && row.label === 'Más opciones' && !row.text.includes('Más'), JSON.stringify(row))
	await until(() => host.player.next)
	await page.evaluate(() => host.player.show())
	await key('ArrowDown'); await key('ArrowRight', await page.evaluate(() => host.player.buttons.children.length - 1), 60)
	check('con flecha derecha se llega a los puntitos', await page.evaluate(() => document.querySelector('.on').classList.contains('more')))
	await shot('4-puntitos')
	await key('Enter'); check('abren el mismo menú', await page.evaluate(() => document.querySelector('.panel-title').textContent === 'Más opciones' && document.querySelectorAll('.option').length === 6))
	await key('Escape'); await page.evaluate(() => host.player.hide())
	await at(21)
	check('ofrece saltar la intro', await until(() => document.querySelector('.skip.on:not(.hidden)')))
	await shot('2-intro'); await key('Enter')
	check('salta la intro', (await state()).t >= 39.9, JSON.stringify(await state()))
	await option('Subtítulos', 'spa pgssub')
	check('PGS: pide incrustarlo y sigue en el mismo lugar', await running(40) && infos[infos.length - 1].sub === 5 && /remux/.test((await state()).src), JSON.stringify([infos, await state()]))
	await option('Subtítulos', 'No')
	check('sin PGS vuelve a directo', await until(() => /stream\.mp4/.test((document.querySelector('video') || {}).src)) && await running(40), JSON.stringify(infos))
	await page.evaluate(() => host.closePlayer()); infos.length = 0
	await play({ id: 'versiones', type: 'Movie' })
	check('si el archivo tiene otro id, lo averigua y respeta las pistas', await running(.3) && /stream\.mp4/.test((await state()).src) && infos[infos.length - 1].source === 'archivo' && infos[infos.length - 1].sub === -1, JSON.stringify(infos))
	await page.evaluate(() => host.closePlayer()); await play({ id: 'e1', positionMs: 40000 }); await running(40)
	await option('Audio', 'Español')
	check('otro audio, sin audioTracks: pide remux', await until(() => /remux/.test((document.querySelector('video') || {}).src)) && await running(40) && infos[infos.length - 1].audio === 2, JSON.stringify(infos))
	await key('ArrowUp'); await key('ArrowRight', 2, 60); await page.waitForTimeout(1000)
	check('adelantar suma los toques', (await state()).t > 95, JSON.stringify(await state()))
	await at(101); await page.evaluate(() => host.player.hide())
	check('en los créditos ofrece el siguiente', await until(() => /Siguiente episodio/.test((document.querySelector('.skip.on:not(.hidden)') || {}).textContent)))
	await key('Enter')
	check('pasa al episodio 2 y conserva el audio', await until(() => host.player.item && host.player.item.id === 'e2') && await running(.3) && await page.evaluate(() => host.player.audioIndex === 2))
	const n = reports.length
	await at(119)
	check('al terminar el último se cierra', await until(() => !document.querySelector('video')))
	await page.waitForTimeout(200)
	check('avisa el fin', reports.slice(n).some(([e, b]) => e === '/Stopped' && b.ItemId === 'e2' && b.PositionTicks > ticks(110)), JSON.stringify(reports.slice(-2)))

	infos.length = 0
	await play({ id: 'roto', type: 'Movie' })
	check('archivo roto: directo, remux, recodificado y avisa', await until(() => /No se pudo reproducir/.test((document.querySelector('.toast.show') || {}).textContent)) && infos.length === 3 && !infos[1].direct && infos[1].copy && !infos[2].copy, JSON.stringify(infos))

	reports.length = 0
	await play({ id: 's', type: 'Series' }, { shuffle: true })
	check('mezcla', await running(.3) && await page.evaluate(() => host.player.queue.length === 2 && host.player.ambient))
	for (let i = 0; i < 3; i++) { await page.evaluate(() => host.player.playNext()); await running(.2) }
	check('la mezcla no se termina', await running(.2))
	await key('Escape', 2)
	check('la mezcla no informa avance', !(await page.$('video')) && !reports.some(([e]) => e !== 'encoding'), JSON.stringify(reports))

	// Red y conversiones
	infos.length = 0
	await play({ id: 'e1', positionMs: 30000 }); await running(31)
	await page.evaluate(() => host.player.failed({ code: 2 }))
	check('un corte de red vuelve a pedir lo mismo, sin convertir', await until(() => host.player.cuts === 0 && host.player.reporting && host.player.pending == null && host.player.video.currentTime > 30.5, null, 8000) && infos.length === 2 && infos[1].direct, JSON.stringify(infos))
	await option('Subtítulos', 'spa pgssub'); await until(() => /remux/.test((host.player.video || {}).src) && host.player.reporting); await running(31)
	await page.evaluate(() => host.player.video.pause()); await page.waitForTimeout(300); reports.length = 0
	await page.evaluate(() => { host.player.lastReport -= 16000 }); await page.waitForTimeout(500)
	check('en pausa sigue avisando, para que no corten la conversión', reports.length === 1 && reports[0][0] === '/Progress' && reports[0][1].IsPaused, JSON.stringify(reports))
	await page.evaluate(() => host.player.more()); await option(null, 'Calidad')
	check('dice cómo se está viendo', /^Calidad  ·  re/.test(await page.textContent('.panel-title')), await page.textContent('.panel-title')); await key('Escape')
	reports.length = 0; await page.evaluate(() => { host.player.reporting = false; host.closePlayer() }); await page.waitForTimeout(200)
	check('si se sale antes de empezar, libera la conversión', reports.map(r => r[0]).join() === 'encoding', JSON.stringify(reports))

	await play({ id: 'e1', positionMs: 50000 })
	check('retoma por la mitad', await running(50) && (await state()).t < 56)
	await page.mouse.move(500, 500); await page.mouse.move(900, 600)
	const line = await page.locator('.timeline').boundingBox()
	await page.mouse.click(line.x + line.width * .75, line.y + 28); await page.waitForTimeout(500)
	const c = (await state()).t
	check('clic en la línea de tiempo', c > 88 && c < 93, String(c))
	await shot('3-puntero')
	await key('Escape', 2)

	await play({ id: 'claro', type: 'Movie', positionMs: 52000 }); await running(52)
	await option('Subtítulos', 'spa vtt'); await until(() => /Ágata/.test(document.querySelector('.subs').textContent))
	const style = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.subs p')); return [s.fontWeight, s.fontFamily, s.color, s.webkitTextStrokeWidth].join() })
	check('subtítulos: Inter 600, blancos y sin contorno', /^600,Inter.*rgb\(255, 255, 255\),0px$/.test(style), style)
	await page.evaluate(() => { host.player.hide(); host.player.video.pause() }); await page.evaluate(() => host.player.hide())
	await until(() => !document.querySelector('.toast.show'))
	await shot('5-subtitulos-sobre-blanco')
	const gap = () => page.evaluate(() => {
		const box = s => document.querySelector(s).getBoundingClientRect()
		const last = [...document.querySelectorAll('.subs p')].pop().getBoundingClientRect()
		return { under: Math.round(1080 - last.bottom), free: Math.round(box('.names').top - last.bottom), moved: ['.subs', '.subs p', 'video'].some(s => getComputedStyle(document.querySelector(s)).transform !== 'none') }
	})
	const low = await gap()
	await page.evaluate(() => { host.player.show() })
	const high = await gap()
	check('con los controles, los subtítulos quedan por encima del título', low.under === 76 && high.under === 362 && high.free >= 24 && !high.moved, JSON.stringify([low, high]))
	await shot('6-botones-sobre-blanco')
	await page.evaluate(() => host.player.more())
	check('al abrir un panel vuelven abajo', (await gap()).under === 76)
	await key('Escape'); check('al cerrarlo suben con los controles', (await gap()).under === 362)
	await key('Escape'); check('al ocultar los controles bajan', (await gap()).under === 76, JSON.stringify(await gap()))
}

try { await (ambient ? ambientSuite() : process.env.SUITE === 'idiomas' ? languageSuite() : process.env.SUITE === 'subtitulos' ? subtitleSuite() : playerSuite()) } catch (e) { t.fail(e) }
server.close()
await t.end()
