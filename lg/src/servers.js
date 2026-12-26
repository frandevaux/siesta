import { publicInfo } from './api.js'
import { tv } from './tv.js'

export const PORT = 8096

/**
 * Direcciones para probar según lo escrito, de la más a la menos probable: el puerto y el protocolo se pueden omitir,
 * y con el final de la IP alcanza si se conoce la red de la tele (prefix, como "192.168.1.").
 */
export function candidates(typed, prefix) {
	const text = typed.trim().replace(/\/+$/, '')
	if (!text) return []
	if (/^https?:\/\//i.test(text)) return [text]
	const host = text.split('/')[0]
	const path = text.slice(host.length)
	if (host.includes(':')) return [`http://${text}`, `https://${text}`]
	if (prefix && /^\d+$/.test(host) && host >= 1 && host <= 254) return [`http://${prefix}${host}:${PORT}${path}`, `http://${prefix}${host}${path}`]
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return [`http://${host}:${PORT}${path}`, `http://${text}`]
	return [`https://${text}`, `http://${text}`, `http://${host}:${PORT}${path}`]
}

/** Los tres primeros números de la IP de la tele, con el punto final; null si no se sabe. */
export const prefix = () => (/^(192\.168|10\.\d+|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(tv.ip) ? tv.ip.replace(/\d+$/, '') : null)

/**
 * Pregunta a cada dirección de la red de la tele por el puerto de siempre: una app de webOS no puede usar la difusión.
 * alive() corta la búsqueda.
 */
export async function search(found, alive) {
	const net = prefix()
	if (!net) return
	let n = 0
	const worker = async () => {
		while (n < 254 && alive()) {
			const url = `http://${net}${++n}:${PORT}`
			try {
				const info = await publicInfo(url, 1500)
				if (info.Id && alive()) found({ url, name: info.ServerName || '' })
			} catch (e) { /* ahí no hay nada */ }
		}
	}
	await Promise.all(Array.from({ length: 32 }, worker))
}
