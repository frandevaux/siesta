// Corre el canal en brs-engine (simulador para Node), aprieta teclas y mira lo que hay en pantalla. El simulador no tiene
// salida de video: acá se la imita avisando que arranca, avanza, se pausa o falla, así que solo se prueba la lógica.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import canvas from 'canvas'

const require = createRequire(import.meta.url)
const brs = require('brs-node')
const { DataType, MediaEvent, KeyArraySpots, KeyBufferSize } = brs
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const KEYS = { back: 0, up: 2, down: 3, left: 4, right: 5, OK: 6, replay: 7, rewind: 8, fastforward: 9, options: 10, play: 13 }
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// Cambia una línea del canal copiado; si el código cambió y no la encuentra, corta: nunca sigue sin el cambio.
function patch(dir, file, from, to) {
	const at = path.join(dir, file)
	const code = fs.readFileSync(at, 'utf8')
	if (code.split(from).length !== 2) throw new Error(`${file} cambió: no se encontró una sola vez ${from}`)
	fs.writeFileSync(at, code.replace(from, () => to))
}

// Copia del canal cuyo programa principal, además, cuenta los textos que se ven. Con network (ver network.mjs) todos los
// pedidos y la difusión van a una red de mentira en esta máquina. fast acorta las esperas: { minute, open, convert, stuck } en ms.
function probed({ network, fast = {} }) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siesta-sim-'))
	fs.cpSync(path.join(root, 'dist/app'), dir, { recursive: true })
	const main = path.join(dir, 'source/main.brs')
	const code = fs.readFileSync(main, 'utf8')
	const patched = code.replace(/msg = wait\(0, port\)/i, 'msg = wait(200, port)\n        if msg = invalid then print "@@" + formatJson(seen(scene, [], 1))')
	if (patched === code) throw new Error('main.brs cambió: no se pudo agregar la sonda')
	fs.writeFileSync(main, patched + `
function seen(node, list, opacity)
    for each n in node.getChildren(-1, 0)
        o = 0
        if n.opacity <> invalid then o = opacity * n.opacity
        if o > 0.05 and n.visible
            if n.subtype() = "Label" and n.text <> "" then list.push(n.text)
            seen(n, list, o)
        end if
    end for
    return list
end function
`)
	if (network) {
		patch(dir, 'lib/http.brs', 'transfer.SetUrl(url)', `transfer.SetUrl("${network.url}/" + url.replace("://", "/"))`)
		patch(dir, 'lib/api.brs', '255.255.255.255:7359', `127.0.0.1:${network.udp}`)
	}
	if (fast.open) patch(dir, 'ui/player.brs', '> 25000', `> ${fast.open}`)
	if (fast.convert) patch(dir, 'ui/player.brs', '> 60000', `> ${fast.convert}`)
	if (fast.stuck) patch(dir, 'ui/player.brs', '< 30000', `< ${fast.stuck}`)
	if (fast.minute) patch(dir, 'ui/player.brs', 'minutes * 60000', `minutes * ${fast.minute}`)
	return dir
}

export async function launch({ network, fast, registry = {}, locale = 'es_MX', verbose = !!process.env.VERBOSE, video = {} } = {}) {
	const dir = probed({ network, fast })
	const device = {
		developerId: 'siesta', friendlyName: 'Roku de prueba', deviceModel: '4802X', clientId: '00000000-0000-4000-8000-000000000001',
		// Sin una IP de red doméstica la app no recorre la red
		localIps: [network ? 'eth1,192.168.1.77' : 'eth1,127.0.0.1'], locale, displayMode: '1080p', customFeatures: [], extensions: new Map([[brs.SupportedExtension.SceneGraph, 'brs-sg.node.js']]),
		audioCodecs: ['aac', 'ac3', 'eac3', 'mp3', 'flac'], videoFormats: new Map([['codecs', ['mpeg4 avc', 'hevc', 'vp9']], ['containers', ['mp4', 'mkv', 'hls', 'ts']]]),
		registry: new Map(Object.entries(registry).map(([k, v]) => [`siesta.siesta.${k}`, JSON.stringify({ v })])), assets: new ArrayBuffer(0)
	}
	const payload = await brs.createPayloadFromFiles([], device, undefined, dir)
	payload.extensions = [brs.SupportedExtension.SceneGraph]
	// El simulador reutiliza el objeto entre corridas, con el registro de la anterior adentro
	payload.device = { ...payload.device, registryBuffer: undefined }
	const buffer = new SharedArrayBuffer(4 * (brs.DataBufferIndex + brs.DataBufferSize))
	const shared = new Int32Array(buffer).fill(-1)
	const app = { texts: [], log: [], registry: device.registry, frame: null, video: { commands: [], playing: false, at: 0, duration: 7200, ...video }, ended: false }
	let ticker

	const media = (event, index = 0) => {
		Atomics.store(shared, DataType.VDX, index)
		Atomics.store(shared, DataType.VDO, event)
	}
	app.media = media
	brs.subscribeHost('prueba', (event, data) => {
		if (event === 'frame') { app.frame = data; return }
		if (event === 'registry') { app.registry = data.current; return }
		if (event !== 'message') { if (verbose) console.log('[' + event + ']', String(data?.message ?? data).slice(0, 300)); return }
		if (typeof data !== 'string') return
		if (data.startsWith('video,')) { command(data); return }
		if (data.startsWith('print,@@')) {
			try { app.texts = JSON.parse(data.slice(8)) } catch { /* línea cortada */ }
			return
		}
		const line = data.replace(/^(print|warning|error|debug|stop|end|start),/, '').trimEnd()
		if (line) app.log.push(line)
		if (verbose && line) console.log('  |', line)
	})
	function command(text) {
		app.video.commands.push(text)
		if (verbose) console.log('  >', text)
		const [, what, ...rest] = text.split(',')
		const v = app.video
		if (what === 'play') {
			if (v.fail) { media(MediaEvent.Failed, v.fail); return }
			if (v.stall) return
			v.playing = !v.frozen
			media(MediaEvent.StartStream)
			Atomics.store(shared, DataType.VDR, v.duration)
		} else if (what === 'pause') { v.playing = false; media(MediaEvent.Paused) }
		else if (what === 'resume') { v.playing = true; media(MediaEvent.Resumed) }
		else if (what === 'stop') v.playing = false
		else if (what === 'seek') { v.at = Number(rest[0]) / 1000; Atomics.store(shared, DataType.VPS, Math.round(v.at)) }
	}
	ticker = setInterval(() => {
		if (!app.video.playing) return
		app.video.at++
		Atomics.store(shared, DataType.VPS, app.video.at)
	}, 1000)

	const send = async (code, mod) => {
		// Si está ocupado dibujando, la cola de teclas se llena
		for (let n = 0; n < 200; n++) {
			for (let i = 0; i < KeyBufferSize; i++) {
				const at = i * KeyArraySpots
				if (Atomics.load(shared, DataType.KEY + at) >= 0) continue
				Atomics.store(shared, DataType.RID + at, brs.RemoteType.SIM)
				Atomics.store(shared, DataType.MOD + at, mod)
				Atomics.store(shared, DataType.KEY + at, code + mod)
				return
			}
			await sleep(50)
		}
		throw new Error('la app no atiende las teclas')
	}
	app.press = async (...keys) => {
		for (const key of keys) {
			await send(KEYS[key], 0)
			await sleep(app.pace ?? 60)
			await send(KEYS[key], 100)
			await sleep(app.pace ?? 120)
		}
	}
	app.hold = async (key, ms) => { await send(KEYS[key], 0); await sleep(ms); await send(KEYS[key], 100); await sleep(100) }
	app.type = async text => { for (const c of text) { await send(c.codePointAt(0), 0); await sleep(60); await send(c.codePointAt(0), 100); await sleep(60) } }
	app.until = async (what, test, ms = 15000) => {
		const end = Date.now() + ms
		while (Date.now() < end) {
			if (await test()) return
			await sleep(100)
		}
		throw new Error(`no pasó: ${what}\n  en pantalla: ${JSON.stringify(app.texts)}\n  consola: ${app.log.slice(-12).join('\n           ')}`)
	}
	app.sees = (text, ms) => app.until(`se ve "${text}"`, () => app.texts.some(t => text instanceof RegExp ? text.test(t) : t === text), ms)
	app.gone = (text, ms) => app.until(`no se ve "${text}"`, () => !app.texts.some(t => text instanceof RegExp ? text.test(t) : t === text), ms)
	app.shot = file => {
		const f = app.frame
		const c = canvas.createCanvas(f.width, f.height)
		const g = c.getContext('2d')
		g.putImageData(new canvas.ImageData(new Uint8ClampedArray(f.data), f.width, f.height), 0, 0)
		// Donde iría el video queda transparente
		g.globalCompositeOperation = 'destination-over'
		g.fillRect(0, 0, f.width, f.height)
		return fs.promises.writeFile(file, c.toBuffer(file.endsWith('.jpg') ? 'image/jpeg' : 'image/png'))
	}
	app.saved = key => { const v = [...app.registry].find(([k]) => k.endsWith('.' + key)); return v ? JSON.parse(v[1]).v : undefined }
	app.done = brs.executeApp(payload, { sharedBuffer: buffer }).then(r => { app.ended = true; return r })
	app.close = async () => {
		clearInterval(ticker)
		if (!app.ended) await brs.terminateApp()
		await app.done
		brs.unsubscribeHost('prueba')
		fs.rmSync(dir, { recursive: true, force: true })
	}
	return app
}
