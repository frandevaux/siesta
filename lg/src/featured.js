import { featuredItems } from './api.js'
import { leastSeenFirst, markShown, parseItems, pickFeatured } from './models.js'
import { batch, session } from './prefs.js'

const REMEMBER = 60
let pending = null
let owner = ''

/** Lo que ya está en "Seguir viendo", contando la serie de cada episodio. */
const busyIds = upNext => new Set([].concat(...upNext.map(i => [i.id, i.seriesId])).filter(Boolean))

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
	const b = batch.get()
	const seen = b.used ? b.next.map(i => i.Id) : []
	const mine = pending = pickFeatured(featuredItems, { busy: busyIds(upNext), shown: b.shown || [], now: seen }).then(next => {
		// Si mientras tanto se cerró la sesión, no se guarda nada
		if (session.token !== token) return
		const shown = batch.get().shown || []
		batch.set({ next: leastSeenFirst(next, shown), used: false, shown })
	})
	const done = () => { if (pending === mine) pending = null }
	mine.then(done, done)
	return mine
}
