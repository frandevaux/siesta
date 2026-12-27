import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
/** Comprobaciones de LG que en Samsung dan distinto a propósito: { nombre: motivo }. */
export const different = {}

/** Abre la app en Chrome desde file://, sobre una tele simulada. Misma interfaz que lg/test/browser.mjs. */
export async function start(name, session, locale = 'es-AR', tv = {}) {
	const shots = 'dist/capturas'
	mkdirSync(shots, { recursive: true })
	const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
	const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale })
	const errors = new Set()
	const wrong = new Set()
	const expected = []
	const clean = s => s.replace(/ApiKey=[^&]*/i, 'ApiKey=…').slice(0, 200)
	page.on('pageerror', e => errors.add(`excepción: ${e.message}`))
	page.on('console', m => { if (m.type() === 'info') console.log('  ·', m.text()); else if (m.type() === 'error') errors.add(m.text()) })
	page.on('response', r => { if (r.status() >= 400) errors.add(`${r.status()} ${clean(r.url())}`) })
	await page.route('**/webapis.js', r => r.fulfill({ contentType: 'text/javascript', body: '' }))
	await page.addInitScript({ path: 'test/fake-tv.js' })
	await page.addInitScript(o => { fakeTv(o); document.addEventListener('DOMContentLoaded', () => { document.head.appendChild(document.createElement('style')).textContent = 'object{visibility:hidden}' }) }, tv)
	if (session) await page.addInitScript(s => { if (!localStorage.getItem('server')) for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])) }, session)
	await page.goto(`file://${process.cwd()}/dist/app/index.html`)
	let failed = 0, passed = 0
	const check = (what, ok, extra = '') => {
		if (different[what]) {
			if (ok) { failed++; console.log('✖', what, '(se esperaba distinto que en LG)') } else console.log('≠', what, `(${different[what]})`)
			return
		}
		ok ? passed++ : failed++
		console.log(ok ? '✔' : '✖', what, ok ? '' : extra)
	}
	return {
		page, expected, check,
		key: async (k, times = 1, wait = 200) => { for (let i = 0; i < times; i++) { await page.keyboard.press(k); await page.waitForTimeout(wait) } },
		/** Una tecla del control por su código, que Chrome no conoce. */
		remote: async (code, { repeat = false, wait = 200 } = {}) => {
			await page.evaluate(([code, repeat]) => {
				for (const type of ['keydown', 'keyup']) {
					const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, repeat })
					Object.defineProperty(e, 'keyCode', { value: code })
					;(document.activeElement || document.body).dispatchEvent(e)
				}
			}, [code, repeat])
			await page.waitForTimeout(wait)
		},
		shot: async n => { await page.waitForTimeout(450); await page.screenshot({ path: `${shots}/${name}-${n}.png` }) },
		on: () => page.evaluate(() => (document.querySelector('.on') || {}).textContent || ''),
		until: (f, arg, timeout = 12000) => page.waitForFunction(f, arg, { timeout }).then(() => true, () => false),
		fail: e => { failed++; console.log('✖', e.stack) },
		end: async () => {
			for (const w of await page.evaluate(() => fake.wrong)) wrong.add(w)
			check('AVPlay: ninguna llamada fuera de lugar', !wrong.size, [...wrong].join(', '))
			const bad = [...errors].filter(e => !expected.some(x => e.includes(x)))
			if (bad.length) { failed++; console.log(`✖ errores en consola:\n${bad.join('\n')}`) }
			await browser.close()
			console.log(`${passed} bien, ${failed} mal`)
			process.exit(failed ? 1 : 0)
		},
	}
}
