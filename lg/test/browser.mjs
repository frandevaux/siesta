import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

/** Abre la app en Chrome desde file://, como corre en la tele. */
export async function start(name, session, locale = 'es-AR') {
	const shots = process.argv[2] || 'dist/capturas'
	mkdirSync(shots, { recursive: true })
	const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
	const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale })
	const errors = new Set()
	const expected = []
	const clean = s => s.replace(/ApiKey=[^&]*/i, 'ApiKey=…').slice(0, 200)
	page.on('pageerror', e => errors.add(`excepción: ${e.message}`))
	page.on('console', m => { if (m.type() === 'info') console.log('  ·', m.text()); else if (m.type() === 'error') errors.add(m.text()) })
	page.on('response', r => { if (r.status() >= 400) errors.add(`${r.status()} ${clean(r.url())}`) })
	if (session) await page.addInitScript(s => { if (!localStorage.getItem('server')) for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])) }, session)
	await page.goto(`file://${resolve('app/index.html')}`)
	let failed = 0
	return {
		page, expected,
		key: async (k, times = 1, wait = 200) => { for (let i = 0; i < times; i++) { await page.keyboard.press(k); await page.waitForTimeout(wait) } },
		shot: async n => { await page.waitForTimeout(450); await page.screenshot({ path: `${shots}/${name}-${n}.png` }) },
		on: () => page.evaluate(() => (document.querySelector('.on') || {}).textContent || ''),
		until: (f, arg, timeout = 12000) => page.waitForFunction(f, arg, { timeout }).then(() => true, () => false),
		check: (what, ok, extra = '') => { if (!ok) failed++; console.log(ok ? '✔' : '✖', what, ok ? '' : extra) },
		fail: e => { failed++; console.log('✖', e.stack) },
		end: async () => {
			const bad = [...errors].filter(e => !expected.some(x => e.includes(x)))
			if (bad.length) { failed++; console.log(`✖ errores en consola:\n${bad.join('\n')}`) }
			await browser.close()
			process.exit(failed ? 1 : 0)
		},
	}
}
