/**
 * Lo que hace falta para saber qué falló en una tele sin acceso a su consola. Queda en la tele y se ve en Ajustes.
 * Nunca lleva direcciones, usuarios ni títulos: la idea es poder compartir una foto de la pantalla.
 */
const KEY = 'diagnostics', LIMIT = 8

function read() {
	try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch (e) { return {} }
}
function write(change) {
	try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...change })) } catch (e) { console.warn('Sin diagnóstico', e && e.name) }
}

export const clean = text => String(text)
	.replace(/\w+:\/\/\S+/g, '…')
	.replace(/\d{1,3}(\.\d{1,3}){3}(:\d+)?/g, '…')
	.slice(0, 110)

/** Datos que la tele no quiso dar en este arranque. */
export const missing = new Set()

/** Los últimos problemas, el más nuevo primero: { at, text, times }. */
export const problems = () => read().problems || []
export function note(what) {
	const text = clean(what)
	const [last, ...rest] = problems()
	const again = last && last.text === text
	write({ problems: [{ at: Date.now(), text, times: again ? last.times + 1 : 1 }, ...(again ? rest : problems())].slice(0, LIMIT) })
}

/** Cómo salió la última reproducción: { method, reasons, media, ms }. */
export const lastPlayed = () => read().played || null
export const played = p => write({ played: { ...p, reasons: String(p.reasons || '').replace(/[^\w,]/g, '').replace(/,/g, ', ') } })

export const forget = () => { try { localStorage.removeItem(KEY) } catch (e) { /* no había nada */ } }

/** Fallas del programa. El texto de un SyntaxError puede traer un pedazo de lo que contestó el servidor. */
export function watchErrors() {
	const tell = e => e && note(e.name === 'SyntaxError' ? e.name : `${e.name || 'Error'}: ${e.message || ''}`)
	addEventListener('error', e => tell(e.error))
	addEventListener('unhandledrejection', e => tell(e.reason))
}
