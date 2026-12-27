// Jellyfin simulado, con lo justo para reproducir. Los pedidos quedan anotados en log
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const ticks = s => s * 1e7
export async function serve() {
	mkdirSync('dist/medios', { recursive: true })
	const file = 'dist/medios/corto.mp4'
	if (!existsSync(file)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=24:d=120', '-f', 'lavfi', '-i', 'sine=f=300:d=120',
		'-c:v', 'libx264', '-g', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', file])
	const media = readFileSync(file)
	const picture = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080', '-frames:v', '1', '-f', 'mjpeg', '-'])
	const log = { reports: [], infos: [], auth: [] }
	const languages = ['eng', 'spa', 'por']
	const item = id => ({ Id: id, Type: 'Movie', Name: `Película ${id}`, RunTimeTicks: ticks(120), UserData: {}, BackdropImageTags: ['f'], ImageTags: { Primary: 'p' } })
	const server = createServer(async (q, r) => {
		for (const h of ['Origin', 'Headers', 'Methods']) r.setHeader(`Access-Control-Allow-${h}`, h === 'Headers' ? '*, authorization, content-type' : '*')
		if (q.method === 'OPTIONS') return r.writeHead(204).end()
		let body = ''
		for await (const c of q) body += c
		const { pathname: p, searchParams: s } = new URL(q.url, 'http://x')
		const json = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)) }
		if (q.headers.authorization) log.auth.push(q.headers.authorization)
		const id = (/\/(?:Items|Videos)\/([^/]+)/.exec(p) || [])[1]
		if (p.startsWith('/Sessions/Playing')) { log.reports.push([p.slice(17), JSON.parse(body || '{}')]); return r.writeHead(204).end() }
		if (p === '/Videos/ActiveEncodings') { log.reports.push(['encoding', {}]); return r.writeHead(204).end() }
		if (p.endsWith('/PlaybackInfo')) {
			const b = JSON.parse(body)
			log.infos.push(b)
			return json({ PlaySessionId: `ps${log.infos.length}`, MediaSources: [{ Id: id, Container: 'mkv', SupportsDirectPlay: b.EnableDirectPlay && id !== 'convertido', SupportsDirectStream: b.AllowVideoStreamCopy,
				DefaultAudioStreamIndex: 1, TranscodingUrl: `/Videos/${id}/master.m3u8?ApiKey=x&TranscodeReasons=x`,
				MediaStreams: [{ Index: 0, Type: 'Video', Codec: 'h264' }, ...languages.map((Language, i) => ({ Index: i + 1, Type: 'Audio', Language, DisplayTitle: Language, IsDefault: !i }))] }] })
		}
		if (p.includes('/Images/')) { r.setHeader('Content-Type', 'image/jpeg'); return r.end(picture) }
		if (p.startsWith('/Videos/')) {
			const [, a, z] = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '') || []
			const from = Number(a || 0), to = z ? Number(z) : media.length - 1
			r.writeHead(a ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(a && { 'Content-Range': `bytes ${from}-${to}/${media.length}` }) })
			return r.end(media.subarray(from, to + 1))
		}
		if (p === '/System/Info/Public') return json({ Id: 'x', ServerName: 'Casa' })
		if (p === '/QuickConnect/Initiate') return json({ Code: '123456', Secret: 's' })
		if (p === '/QuickConnect/Connect') return json({ Authenticated: false })
		if (p === '/Users/AuthenticateByName') return json({ AccessToken: 't', User: { Id: 'u' } })
		if (p === '/Items' && s.get('includeItemTypes') === 'Movie') return json({ Items: ['a', 'b', 'c'].map(item) })
		if (id) return json(p.endsWith(id) ? item(id) : { Items: [] })
		json({ Items: [] })
	}).listen(0, '127.0.0.1')
	await new Promise(r => server.once('listening', r))
	return { log, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close() } }
}
