// Rehace las capturas de docs/ con la demo pública de Jellyfin, en el simulador: npm run screenshots
// El simulador no muestra video, así que no hay captura del reproductor.
import { mkdirSync } from 'node:fs'
import { launch, sleep } from '../tests/sim.mjs'

const server = 'https://demo.jellyfin.org/stable'
const out = new URL('../docs/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const login = await fetch(server + '/Users/AuthenticateByName', {
	method: 'POST', body: JSON.stringify({ Username: 'demo', Pw: '' }),
	headers: { 'Content-Type': 'application/json', Authorization: 'MediaBrowser Client="Siesta", Device="Capturas", DeviceId="siesta-capturas", Version="0"' }
})
const { AccessToken: token, User } = await login.json()
const app = await launch({ registry: { server, token, user: User.Id } })
const names = () => app.texts.filter(t => !/^(Inicio|Películas|Series|Colecciones|Buscar|Ajustes)$/.test(t))
try {
	await app.until('carga el inicio', () => app.texts.length > 14, 90000)
	await sleep(12000)
	await app.shot(out + 'inicio.jpg')
	await app.press('up', 'right')
	await app.sees('Orden: Nombre', 30000)
	await sleep(12000)
	await app.press('down', 'right', 'right')
	await sleep(6000)
	await app.shot(out + 'peliculas.jpg')
	await app.press('OK')
	await app.sees(/Reproducir|Continuar/, 30000)
	await sleep(15000)
	await app.shot(out + 'pelicula.jpg')
	console.log(names().slice(0, 4))
} finally {
	await app.close()
}
process.exit()
