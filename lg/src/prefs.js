import { recent } from './models.js'

const read = (key, fallback) => {
	try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback } catch (e) { return fallback }
}
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch (e) { console.warn('No se pudo guardar', key, e) } }

/** Preferencias de esta tele. */
export const prefs = {}
const DEFAULTS = {
	subtitleLanguage: '', // vacío = apagados
	subtitleSize: 1,
	intros: 'ask', // "ask", "auto" u "off"
	back: 10,
	forward: 30,
	maxMbps: 200,
}
for (const [name, fallback] of Object.entries(DEFAULTS)) {
	Object.defineProperty(prefs, name, { get: () => read(name, fallback), set: v => write(name, v) })
}

/** Orden elegido en cada pestaña, según los tipos que muestra. */
export const savedSort = types => read('sorts', {})[types]
export const saveSort = (types, sort) => write('sorts', { ...read('sorts', {}), [types]: sort })

/** Archivos que la tele no puede abrir directo: la próxima vez se piden reempaquetados de entrada. */
export const needsRemux = id => read('remux', []).includes(id)
export const setNeedsRemux = id => { if (!needsRemux(id)) write('remux', read('remux', []).concat(id).slice(-500)) }

/** Lo último que se mezcló, para tenerlo a mano en Inicio. */
export const mixes = () => read('mixes', [])
export const addMix = id => write('mixes', recent(mixes(), id))
export const removeMix = id => write('mixes', mixes().filter(i => i !== id))

/** Destacados de Inicio: { next: tanda guardada, used: ya se mostró, shown: últimos ids mostrados }. */
export const batch = { get: () => read('featured', {}), set: v => write('featured', v) }

function newId() {
	const bytes = crypto.getRandomValues(new Uint8Array(16))
	return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Servidor y credenciales, en el almacenamiento privado de la app. */
export const session = {
	deviceName: 'LG webOS TV',
	deviceId: read('device', null) || newId(),
	get server() { return read('server', '') },
	set server(v) { write('server', v) },
	get token() { return read('token', '') },
	get userId() { return read('user', '') },
	/** Servidores ya usados en esta tele, el último primero: { url, name }. */
	get known() { return read('servers', []) },
	remember(used) { write('servers', [used, ...this.known.filter(s => s.url !== used.url)].slice(0, 3)) },
	get loggedIn() { return !!(this.server && this.token) },
	login(token, userId) { write('token', token); write('user', userId) },
	logout() {
		localStorage.removeItem(`home-${this.userId}`)
		localStorage.removeItem('mixes')
		localStorage.removeItem('featured')
		this.login('', '')
	},
	get authHeader() {
		return `MediaBrowser Client="Siesta", Device="${this.deviceName}", DeviceId="${this.deviceId}", Version="${VERSION}"` +
			(this.token ? `, Token="${this.token}"` : '')
	},
}
write('device', session.deviceId)
