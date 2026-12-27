// Servidor de mentira para las pruebas: contesta lo que la app pide y anota los avisos de reproducción.
import http from 'node:http'
import canvas from 'canvas'

const T = 10000000
const color = id => `hsl(${[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7)} 55% 38%)`

function movie(n, extra = {}) {
	return {
		Id: `movie${n}`, Name: `Película ${n}`, Type: 'Movie', MediaType: 'Video', ProductionYear: 2000 + n, RunTimeTicks: 7200 * T, Overview: `Sinopsis de la película ${n}. ` + 'Texto largo para ver cómo corta. '.repeat(6),
		Genres: ['Drama', 'Comedia', 'Acción'], CommunityRating: 7.4, CriticRating: 81, OfficialRating: 'PG-13', ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'],
		UserData: { PlaybackPositionTicks: 0, Played: false, IsFavorite: false }, ...extra
	}
}
function episode(s, n, extra = {}) {
	return {
		Id: `ep${s}x${n}`, Name: `Capítulo ${s}.${n}`, Type: 'Episode', MediaType: 'Video', SeriesId: 'series1', SeriesName: 'Serie 1', ParentIndexNumber: s, IndexNumber: n, SeasonId: `season${s}`, SeasonName: `Temporada ${s}`,
		RunTimeTicks: 1800 * T, Overview: 'De qué va el capítulo.', ImageTags: { Primary: 'p' }, UserData: { PlaybackPositionTicks: 0, Played: false, IsFavorite: false }, ...extra
	}
}

export async function start(options = {}) {
	const o = { password: 'secreta', quickConnect: true, movies: 14, ...options }
	const movies = Array.from({ length: o.movies }, (_, i) => movie(i + 1))
	const series = [1, 2, 3].map(n => movie(n, { Id: `series${n}`, Name: `Serie ${n}`, Type: 'Series' }))
	const episodes = [episode(0, 1), ...[1, 2, 3].map(n => episode(1, n)), ...[1, 2].map(n => episode(2, n))]
	const videos = [1, 2, 3].map(n => movie(n, { Id: `video${n}`, Name: `Recital ${n}`, Type: 'MusicVideo' }))
	const sets = [movie(1, { Id: 'set1', Name: 'Colección 1', Type: 'BoxSet' })]
	const people = [{ Id: 'person1', Name: 'Ana Actriz', Type: 'Person', ImageTags: { Primary: 'p' } }]
	if (movies[1]) movies[1].UserData.PlaybackPositionTicks = 600 * T
	Object.assign(movies[0] ?? {}, {
		People: [{ Id: 'person1', Name: 'Ana Actriz', Role: 'Ella', Type: 'Actor', PrimaryImageTag: 'p' }],
		Chapters: [0, 600, 1200].map((s, i) => ({ StartPositionTicks: s * T, Name: `Parte ${i + 1}` })),
		Trickplay: { movie1: { 320: { Width: 320, Height: 180, TileWidth: 2, TileHeight: 2, ThumbnailCount: 720, Interval: 10000 } } }
	})
	const all = () => [...movies, ...series, ...episodes, ...videos, ...sets, ...people]
	const s = { options: o, requests: [], reports: [], approved: false, movies, episodes, segments: {}, added: 0, reject: false, subtitles: undefined }

	const images = new Map()
	function image(id, type, w, h) {
		const key = [id, type, w, h].join()
		if (!images.has(key)) {
			const c = canvas.createCanvas(w, h)
			const x = c.getContext('2d')
			x.fillStyle = color(id + type)
			x.fillRect(0, 0, w, h)
			images.set(key, c.toBuffer('image/jpeg'))
		}
		return images.get(key)
	}

	// Una hoja de miniaturas de 2 × 2: cada cuadro con su color, y el número de hoja
	const QUARTERS = ['#c00000', '#00a000', '#0000c0', '#c0c000']
	function sheet(path) {
		const c = canvas.createCanvas(640, 360)
		const x = c.getContext('2d')
		QUARTERS.forEach((color, i) => {
			x.fillStyle = color
			x.fillRect((i % 2) * 320, (i >> 1) * 180, 320, 180)
			x.fillStyle = '#fff'
			x.font = '48px sans-serif'
			x.fillText(`${Number(path.match(/(\d+)\.jpg$/)[1]) * 4 + i}`, (i % 2) * 320 + 20, (i >> 1) * 180 + 60)
		})
		return c.toBuffer('image/jpeg')
	}

	function answer(method, path, q, body, authorized) {
		const list = (items, total = items.length) => ({ Items: items, TotalRecordCount: total + s.added, StartIndex: 0 })
		if (path === '/system/info/public') return { Id: 'servidor1', ServerName: 'Casa', Version: '10.11.0' }
		if (path === '/quickconnect/initiate') return o.quickConnect ? { Code: '123456', Secret: 'secreto' } : 401
		if (path === '/quickconnect/connect') return { Authenticated: s.approved }
		if (path === '/users/authenticatewithquickconnect') return { AccessToken: 'llave', User: { Id: 'u1' } }
		if (path === '/users/authenticatebyname') return body.Pw === o.password ? { AccessToken: 'llave', User: { Id: 'u1' } } : 401
		if (!authorized || s.reject) return 401
		if (path === '/userviews') return list([{ Id: 'lib1', Name: 'Películas', CollectionType: 'movies' }, { Id: 'lib2', Name: 'Series', CollectionType: 'tvshows' }, { Id: 'lib3', Name: 'Recitales', CollectionType: 'musicvideos' }])
		if (path === '/useritems/resume') return list(q.parentid ? [] : movies.filter(m => m.UserData.PlaybackPositionTicks > 0))
		if (path === '/shows/nextup') return list([episodes[1]])
		if (path === '/items/latest') return q.parentid === 'lib1' ? movies.slice(0, 8) : q.parentid === 'lib2' ? series : videos
		if (path === '/genres') return list([{ Name: 'Drama' }, { Name: 'Comedia' }])
		if (path === '/persons') return list(people)
		if (path === '/shows/series1/episodes') return list(q.startitemid ? episodes.slice(episodes.findIndex(e => e.Id === q.startitemid)).slice(0, 2) : episodes)
		if (path === '/items') {
			let items = q.ids ? all().filter(i => q.ids.split(',').includes(i.Id)) : []
			const types = (q.includeitemtypes ?? '').split(',')
			if (!q.ids) items = q.personids || q.parentid === 'set1' ? movies.slice(0, 3) : all().filter(i => types.includes(i.Type))
			if (q.filters === 'IsFavorite') items = items.filter(i => i.UserData?.IsFavorite)
			if (q.searchterm) items = items.filter(i => i.Name.toLowerCase().includes(q.searchterm.toLowerCase()))
			const total = items.length
			const from = Number(q.startindex ?? 0)
			return list(items.slice(from, from + Number(q.limit ?? 9999)), total)
		}
		let m
		if ((m = path.match(/^\/items\/([^/]+)$/))) return all().find(i => i.Id.toLowerCase() === m[1]) ?? 404
		if (/^\/items\/[^/]+\/similar$/.test(path)) return list(movies.slice(2, 6))
		if ((m = path.match(/^\/user(played|favorite)items\/([^/]+)$/))) {
			const it = all().find(i => i.Id.toLowerCase() === m[2])
			it.UserData[m[1] === 'played' ? 'Played' : 'IsFavorite'] = method === 'POST'
			return it.UserData
		}
		if ((m = path.match(/^\/items\/([^/]+)\/playbackinfo$/))) return playback(m[1], body)
		if ((m = path.match(/^\/mediasegments\/([^/]+)$/))) return list(s.segments[m[1]] ?? [])
		if (path.startsWith('/sessions/') || path === '/videos/activeencodings') {
			s.reports.push({ what: path.replace(/^\/(sessions|videos)\//, ''), at: Date.now(), body, q })
			return 204
		}
		return 404
	}
	function playback(id, body) {
		const direct = body.EnableDirectPlay && !s.noDirect
		const burned = body.SubtitleStreamIndex === 4
		return {
			PlaySessionId: `s${s.requests.length}`, MediaSources: [{
				Id: id, Container: 'mkv', ETag: 'e', SupportsDirectPlay: direct && !burned, SupportsDirectStream: body.EnableDirectStream, DefaultAudioStreamIndex: 1,
				TranscodingUrl: `/videos/${id}/master.m3u8?MediaSourceId=${id}&TranscodeReasons=Prueba`,
				MediaStreams: s.streams ?? [
					{ Index: 0, Type: 'Video', Codec: 'h264' },
					{ Index: 1, Type: 'Audio', Language: 'eng', DisplayTitle: 'English 5.1', IsDefault: true }, { Index: 2, Type: 'Audio', Language: 'spa', DisplayTitle: 'Español latino' },
					{ Index: 3, Type: 'Subtitle', Language: 'spa', DisplayTitle: 'Español', DeliveryMethod: 'External', DeliveryUrl: `/videos/${id}/subs.vtt` },
					{ Index: 4, Type: 'Subtitle', Language: 'eng', DisplayTitle: 'English PGS', DeliveryMethod: 'Encode' }
				]
			}]
		}
	}

	const server = http.createServer((req, res) => {
		const chunks = []
		if (s.down) { req.socket.destroy(); return }
		req.on('data', c => chunks.push(c))
		req.on('end', () => {
			const url = new URL(req.url, 'http://x')
			const path = url.pathname.toLowerCase()
			const q = Object.fromEntries([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]))
			const text = Buffer.concat(chunks).toString()
			const body = text ? JSON.parse(text) : undefined
			const auth = req.headers.authorization ?? ''
			s.requests.push({ method: req.method, path, q, body, auth })
			let m
			if ((m = path.match(/^\/items\/([^/]+)\/images\/(\w+)/))) {
				const [, id, type] = m
				setTimeout(() => { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end(image(id, type, Number(q.fillwidth ?? 100), Number(q.fillheight ?? 100))) }, type === 'backdrop' ? s.slow ?? 0 : 0)
				return
			}
			if (path.includes('/trickplay/')) { res.writeHead(auth.includes('Token="llave"') ? 200 : 401, { 'Content-Type': 'image/jpeg' }); res.end(sheet(path)); return }
			if (path.endsWith('/subs.vtt')) { res.end(s.subtitles ?? 'WEBVTT\n\n00:00:00.000 --> 02:00:00.000\nHola, esto es un subtítulo\n'); return }
			const r = answer(req.method, path, q, body, auth.includes('Token="llave"'))
			if (typeof r === 'number') { res.writeHead(r); res.end(); return }
			res.writeHead(200, { 'Content-Type': 'application/json' })
			res.end(JSON.stringify(r))
		})
	})
	await new Promise(r => server.listen(o.port ?? 0, '127.0.0.1', r))
	s.url = `http://127.0.0.1:${server.address().port}`
	s.asked = (path, method) => s.requests.filter(r => r.path === path.toLowerCase() && (!method || r.method === method))
	s.close = () => { server.closeAllConnections(); return new Promise(r => server.close(r)) }
	return s
}
