import { randomTitles } from './api.js'
import { markShown, parseItems, pickFeatured } from './models.js'
import { batch, session } from './prefs.js'

const REMEMBER = 300
const SIZE = 6
const MORE = 20
let pending = null
let owner = ''

/** Lo que ya está en "Seguir viendo", contando la serie de cada episodio. */
const busyIds = upNext => new Set([].concat(...upNext.map(i => [i.id, i.seriesId])).filter(Boolean))

/** Películas y series al azar, cada una por su lado; sin ver, salvo que no alcancen para una tanda. */
async function titles(busy) {
	const ask = unplayed => Promise.all(['Movie', 'Series'].map(async t => (await randomTitles(t, unplayed)).filter(i => !busy.has(i.Id))))
	const fresh = await ask(true)
	if (fresh[0].length + fresh[1].length >= SIZE) return fresh
	const all = await ask(false)
	return fresh.map((l, k) => [...l, ...all[k].filter(i => !l.some(j => j.Id === i.Id))])
}

/** Falta pedir otra tanda: la guardada ya se mostró. */
export const spent = () => { const b = batch.get(); return !b.next || !!b.used }

/**
 * Tanda guardada, para dibujar el carrusel sin esperar a la red; null si no hay. Queda guardada aunque se use:
 * si la próxima no llega a pedirse, es mejor repetir que arrancar vacío. No la encabeza el que está a la vista.
 */
export function openBatch(upNext, visible) {
	const b = batch.get()
	if (!b.next) return null
	const busy = busyIds(upNext)
	const items = parseItems(b.next).filter(i => !busy.has(i.id))
	if (b.next.length && !items.length) return null
	if (items.length > 1 && items[0].id === visible) items.push(items.shift())
	batch.set({ next: b.next, used: true, shown: markShown(items.map(i => i.id), b.shown || [], REMEMBER) })
	return items
}

/** Pide la tanda siguiente y la guarda. */
export function prepareBatch(upNext) {
	const { token } = session
	if (pending && owner === token) return pending
	owner = token
	const busy = busyIds(upNext)
	const mine = pending = titles(busy).then(found => {
		// Si mientras tanto se cerró la sesión, no se guarda nada
		if (session.token !== token) return
		const shown = batch.get().shown || []
		batch.set({ next: pickFeatured(found, { skip: busy, shown }, SIZE), used: false, shown })
	})
	const done = () => { if (pending === mine) pending = null }
	mine.then(done, done)
	return mine
}

/** Anota un título que se vio pasar. */
export function remember(id) {
	const b = batch.get()
	batch.set({ ...b, shown: markShown([id], b.shown || [], REMEMBER) })
}

/**
 * Más títulos para seguir el carrusel, sin los que ya tiene (ids) ni lo empezado. Lo reservado para la próxima
 * apertura se usa solo si no queda otra cosa. Vacío si se agotó la biblioteca; null si se cerró la sesión.
 */
export async function moreFeatured(upNext, ids) {
	const { token } = session
	const busy = busyIds(upNext)
	// Cada pedido trae una muestra al azar: antes de darla por agotada se prueba varias veces
	for (let n = 0; n < 4; n++) {
		const found = await titles(busy)
		if (session.token !== token) return null
		const b = batch.get()
		const reserved = n < 3 && b.next && !b.used ? b.next.map(i => i.Id) : []
		const more = pickFeatured(found, { skip: new Set([...busy, ...ids, ...reserved]), shown: b.shown || [] }, MORE)
		if (more.length) return parseItems(more)
	}
	return []
}
