// Capturas del README, siempre con la demo pública de Jellyfin. Uso: npm run screenshots
import { start } from '../test/browser.mjs'

const SERVER = 'https://demo.jellyfin.org/stable'
const login = await (await fetch(`${SERVER}/Users/AuthenticateByName`, {
	method: 'POST', body: JSON.stringify({ Username: 'demo', Pw: '' }),
	headers: { 'Content-Type': 'application/json', Authorization: 'MediaBrowser Client="Siesta", Device="Capturas", DeviceId="siesta-capturas", Version="1"' },
})).json()
const { page, key, until, check, fail, end } = await start('capturas', { server: SERVER, token: login.AccessToken, user: login.User.Id })
const shot = async name => {
	await until(() => [...document.querySelectorAll('.page')].filter(p => p.style.display !== 'none').every(p => [...p.querySelectorAll('.pic img')].every(i => i.complete)))
	// Que el fondo sea el de esta pantalla y haya terminado de aparecer
	await until(() => host.player || (host.backdrop.cache.has(host.backdrop.key) && host.backdrop.shown))
	await page.waitForTimeout(900)
	await page.screenshot({ path: `docs/${name}.jpg`, type: 'jpeg', quality: 82 })
}
const find = (type, name) => page.evaluate(async ([type, name]) => {
	const { server, token, user } = Object.fromEntries(['server', 'token', 'user'].map(k => [k, JSON.parse(localStorage.getItem(k))]))
	const r = await fetch(`${server}/Items?userId=${user}&recursive=true&includeItemTypes=${type}&searchTerm=${encodeURIComponent(name)}`, { headers: { Authorization: `MediaBrowser Token="${token}"` } })
	return (await r.json()).Items[0].Id
}, [type, name])

try {
	check('inicio', await until(() => document.querySelector('.hero .pill') && document.querySelector('.backdrop canvas.in')))
	// El carrusel es al azar: para la captura se busca siempre el mismo título
	await page.evaluate(() => { for (let i = 0; i < 6 && !/Living Dead/.test(host.home.featured[host.home.index].name); i++) host.home.turn(1) })
	await shot('inicio')
	await key('ArrowUp'); await key('ArrowRight'); await until(() => document.querySelector('.grid .card'))
	await key('ArrowDown'); await key('ArrowRight'); await shot('peliculas')
	const movie = await find('Movie', 'Llamigos')
	await page.evaluate(id => { host.top.select(host.top.items.findIndex(i => i.id === id)) }, movie)
	await key('Enter'); await until(() => document.querySelector('.backdrop canvas.in') && document.querySelectorAll('.row').length)
	await shot('pelicula'); await key('Escape')
	await page.evaluate(id => host.play({ id, type: 'Movie', positionMs: 40000 }, { shuffle: false }), movie)
	check('reproductor', await until(() => { const v = document.querySelector('video'); return v && v.currentTime > 41 }))
	await key('Enter'); await shot('reproductor')
} catch (e) { fail(e) }
await end()
