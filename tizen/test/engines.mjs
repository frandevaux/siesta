/**
 * La app en los Chromium viejos que traen las teles, con la tele simulada. Uso: npm run e2e:engines -- /ruta/a/Chromium…
 * Se bajan de https://commondatastorage.googleapis.com/chromium-browser-snapshots/index.html: 576753 es el 69 (Tizen 5.5)
 * y 665002 el 76 (Tizen 6). Playwright no habla con versiones tan viejas: se usa el protocolo de Chrome directo.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from './server.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('dist/capturas', { recursive: true })
const wait = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (what, ok, extra = '') => { if (!ok) failed++; console.log(ok ? '✔' : '✖', what, ok ? '' : extra) }

async function run(binary) {
	const server = await serve()
	const profile = mkdtempSync(join(tmpdir(), 'siesta-motor-'))
	const chrome = spawn(binary, ['--headless', '--disable-gpu', '--no-sandbox', // el aislamiento del 69 no anda en los macOS de ahora; solo abre la app
		 '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--autoplay-policy=no-user-gesture-required',
		'--window-size=1920,1080', '--hide-scrollbars', '--no-first-run', '--disable-background-networking', 'about:blank'])
	const gone = new Promise(r => chrome.once('exit', r))
	let socket
	try {
		const browser = await new Promise((ok, bad) => {
			let text = ''
			chrome.stderr.on('data', d => { text += d; const m = /listening on (ws:\S+)/.exec(text); if (m) ok(m[1]) })
			setTimeout(() => bad(new Error(`no abrió: ${text.slice(-300)}`)), 20000).unref()
		})
		let tab
		for (let i = 0; i < 50 && !tab; i++) { await wait(200); tab = (await (await fetch(`http://${new URL(browser).host}/json`)).json()).find(t => t.type === 'page') }
		socket = new WebSocket(tab.webSocketDebuggerUrl)
		await new Promise(r => { socket.onopen = r })
		const pending = new Map(), errors = []
		let n = 0
		socket.onmessage = ({ data }) => {
			const m = JSON.parse(data)
			if (m.id) return pending.get(m.id)(m)
			if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text)
			if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '))
		}
		const send = (method, params = {}) => new Promise(r => { pending.set(++n, m => r(m.result || m)); socket.send(JSON.stringify({ id: n, method, params })) })
		const run = async code => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? `excepción: ${JSON.stringify(r.exceptionDetails).slice(0, 200)}` : r.result.value }
		const until = async (code, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await run(`!!(${code})`) === true) return true; return false }
		const shot = async name => { await wait(700); writeFileSync(`dist/capturas/motor-${version}-${name}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')) }
		await send('Runtime.enable'); await send('Page.enable')
		await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
		const version = Number(await run('/Chrome\\/(\\d+)/.exec(navigator.userAgent)[1]'))
		console.log(`\n## Chromium ${version}`)
		await send('Page.addScriptToEvaluateOnNewDocument', { source: `${readFileSync('test/fake-tv.js', 'utf8')}
			fakeTv({ version: '${version < 76 ? '5.5' : '6.0'}', tracks: ['eng', 'spa', 'por'] })
			if (!localStorage.getItem('server')) { localStorage.setItem('server', '${JSON.stringify(server.url)}'); localStorage.setItem('token', '"t"'); localStorage.setItem('user', '"u"') }` })
		await send('Page.navigate', { url: `file://${process.cwd()}/dist/app/index.html` })
		check('arranca', await until('window.host && host.home && document.querySelector(".nav .tab.now")'), errors.join('\n'))
		await run('host.nav.select(1); host.nav.flush()')
		check('grilla', await until('document.querySelectorAll(".grid .card").length === 3'))
		await run('host.top.focusContent()'); await shot('grilla')
		await run('host.nav.select(host.nav.tabs.length - 1); host.nav.flush(); host.top.focusContent()')
		check('ajustes', await until('document.querySelector(".setting.on")')); await shot('ajustes')
		await run('host.top.rows[host.top.rows.length - 1].onpick()')
		check('diagnóstico, en una sola pantalla', await until('document.querySelector(".diagnostics .setting.on")') && await run('(e => e.scrollHeight <= e.clientHeight)(document.querySelector(".diagnostics"))')); await shot('diagnostico')
		await run('host.back()')
		await run('host.open({ id: "a", type: "Movie", name: "", genres: [], badges: [], people: [], positionMs: 0 })')
		check('ficha', await until('host.top.header && document.querySelector(".hero .pill.on")'))
		check('fondo con sus degradados y vidrio en los botones', await until('host.backdrop.shown && /^url/.test(document.getElementById("root").style.getPropertyValue("--glass"))')); await shot('ficha')
		await run('host.play({ id: "a", type: "Movie", positionMs: 30000 })')
		// Los Chromium libres no traen H.264: alcanza con que el pedido y las llamadas salgan bien
		check('pide el video y lo abre con AVPlay', await until('fake.calls.some(c => c[0] === "prepareAsync")') && /seekTo.*prepareAsync/.test(await run('fake.calls.map(c => c[0]).join()')), await run('fake.calls.map(c => c[0]).join()'))
		await run('host.closePlayer()')
		await run('host.sessionExpired()')
		check('ingreso', await until('document.querySelector(".login-code").textContent === "123456"')); await shot('ingreso')
		await run('host.back()')
		check('pregunta antes de salir', await until('document.querySelector(".panel-title")')); await shot('salir')
		check('AVPlay: ninguna llamada fuera de lugar', await run('fake.wrong.join()') === '', await run('fake.wrong.join()'))
		const bad = errors.filter(e => !/^(Error de reproducción|No se pudo abrir)/.test(e))
		check('sin errores', !bad.length, bad.join('\n'))
	} catch (e) { failed++; console.log('✖', e.stack) }
	if (socket) socket.close()
	chrome.kill('SIGKILL')
	await gone
	server.close()
	rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}

const binaries = process.argv.slice(2)
if (!binaries.length) { console.log('Falta la ruta de un Chromium viejo; ver el comienzo de test/engines.mjs'); process.exit(1) }
for (const b of binaries) await run(b)
process.exit(failed ? 1 : 0)
