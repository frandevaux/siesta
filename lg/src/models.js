import { decimal, t } from './texts.js'

export const TICKS_PER_MS = 10000

const ref = (itemId, type, tag) => (itemId && tag ? { itemId, type, tag } : null)

/** Videos que no son películas ni episodios. */
export const VIDEOS = 'Video,MusicVideo'

/** Pestaña para las bibliotecas de videos ({ id, name }): una lleva su propio nombre; si hay varias, van juntas. */
export const videoTab = libraries => (!libraries || !libraries.length ? null
	: libraries.length === 1 ? { types: VIDEOS, parent: libraries[0].id, name: libraries[0].name } : { types: VIDEOS, name: t('videos') })

/** "Artista - Evento" en dos renglones; sin guion, todo en el primero. */
export function twoLines(name) {
	const at = name.indexOf(' - ')
	return at > 0 ? [name.slice(0, at).trim(), name.slice(at + 3).trim()] : [name, '']
}

export function parseItem(o) {
	const id = o.Id
	const tags = o.ImageTags || {}
	const user = o.UserData || {}
	const source = (o.MediaSources || [])[0]
	const it = {
		id,
		type: o.Type || '',
		name: o.Name || '',
		seriesId: o.SeriesId || null,
		seriesName: o.SeriesName || null,
		season: o.ParentIndexNumber ?? null,
		episode: o.IndexNumber ?? null,
		year: o.ProductionYear ?? null,
		runtimeMs: (o.RunTimeTicks || 0) / TICKS_PER_MS,
		overview: o.Overview || null,
		genres: o.Genres || [],
		rating: o.OfficialRating || null,
		score: o.CommunityRating ?? null,
		critics: o.CriticRating != null ? Math.round(o.CriticRating) : null, // de 0 a 100
		role: o.Role || null,
		primary: ref(id, 'Primary', tags.Primary || o.PrimaryImageTag),
		thumb: ref(id, 'Thumb', tags.Thumb) || ref(o.ParentThumbItemId, 'Thumb', o.ParentThumbImageTag),
		backdrop: ref(id, 'Backdrop', (o.BackdropImageTags || [])[0]) || ref(o.ParentBackdropItemId, 'Backdrop', (o.ParentBackdropImageTags || [])[0]),
		logo: ref(id, 'Logo', tags.Logo) || ref(o.ParentLogoItemId, 'Logo', o.ParentLogoImageTag),
		positionMs: (user.PlaybackPositionTicks || 0) / TICKS_PER_MS,
		played: !!user.Played,
		favorite: !!user.IsFavorite,
		badges: badges(source ? source.MediaStreams || [] : []),
		trickplay: parseTrickplay(o.Trickplay),
		chapters: (o.Chapters || []).map((c, i) => ({ name: c.Name || t('chapter_n', i + 1), startMs: (c.StartPositionTicks || 0) / TICKS_PER_MS })),
	}
	it.isEpisode = it.type === 'Episode'
	// Recitales, videos caseros y musicales: su imagen no suele traer el nombre, como sí el póster de una película
	it.isVideo = VIDEOS.split(',').includes(it.type)
	it.episodeCode = it.season != null && it.episode != null ? t('episode_code', it.season, it.episode) : null
	const seriesPoster = ref(it.seriesId, 'Primary', o.SeriesPrimaryImageTag)
	it.poster = it.isEpisode ? seriesPoster || it.primary : it.primary || seriesPoster
	// Nombre para una tarjeta suelta: "Temporada 4" sola no dice de qué serie es
	it.label = it.type === 'Season' && it.seriesName ? [it.episode > 0 && t('season_code', it.episode), it.seriesName].filter(Boolean).join(' · ') : it.name
	// Imagen apaisada para tarjetas: el fotograma del episodio o el arte del título
	it.landscape = it.isEpisode ? it.primary || it.thumb || it.backdrop : it.thumb || it.backdrop || it.primary
	const seen = new Set()
	it.people = (o.People || []).filter(p => !seen.has(p.Id) && seen.add(p.Id)).slice(0, 16).map(p => parseItem({ ...p, Type: 'Person' }))
	return it
}

/** Desde qué episodio mostrar la fila: el próximo o, si se pidió una temporada (season), el primero sin ver de ella. */
export function startOf(episodes, next, season) {
	const there = episodes.filter(e => season != null && e.season === season)
	const e = there.find(e => next && e.id === next.id) || there.find(e => !e.played) || there[0] || next
	return Math.max(0, episodes.findIndex(i => e && i.id === e.id))
}

export const parseItems = list => (list || []).map(parseItem)

export const progress = it => (it.runtimeMs > 0 && it.positionMs > 0 ? Math.min(1, it.positionMs / it.runtimeMs) : 0)

/** Lo que se ve en una tarjeta: si no cambió, no hace falta redibujarla. */
const stamp = it => [it.id, it.positionMs, it.played, it.name, it.primary && it.primary.tag].join()
export const sameItems = (a, b) => a.length === b.length && a.every((it, i) => stamp(it) === stamp(b[i]))

function badges(streams) {
	const video = streams.find(s => s.Type === 'Video')
	if (!video) return []
	const audio = streams.find(s => s.Type === 'Audio')
	const range = video.VideoRangeType || ''
	return [
		video.Width >= 3000 ? '4K' : video.Width >= 1200 ? 'HD' : null,
		range.startsWith('DOVI') ? 'Dolby Vision' : range.startsWith('HDR10') ? 'HDR' : range === 'HLG' ? 'HLG' : null,
		{ 8: '7.1', 6: '5.1' }[audio && audio.Channels] || null,
		streams.some(s => s.Type === 'Subtitle') ? 'CC' : null,
	].filter(Boolean)
}

function parseTrickplay(sources) {
	const source = Object.values(sources || {})[0]
	const t = Object.values(source || {}).sort((a, b) => a.Width - b.Width)[0]
	return t && t.Width > 0 && t.Height > 0 && t.TileWidth > 0 && t.TileHeight > 0 && t.Interval > 0
		? { width: t.Width, height: t.Height, cols: t.TileWidth, rows: t.TileHeight, intervalMs: t.Interval } : null
}

export function runtime(ms) {
	const min = Math.max(1, Math.floor(ms / 60000))
	const h = Math.floor(min / 60)
	return !h ? t('minutes', min) : min % 60 ? t('hours_minutes', h, min % 60) : t('hours', h)
}

export function clock(ms) {
	const s = Math.floor(Math.max(0, ms) / 1000)
	const pad = n => String(n).padStart(2, '0')
	const m = Math.floor(s / 60)
	return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

/** Mezcla sin repetir hasta agotar la lista, y sin arrancar la vuelta nueva con lo último que sonó. */
export function reshuffle(items, last, random = Math.random) {
	const mixed = items.slice()
	for (let i = mixed.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[mixed[i], mixed[j]] = [mixed[j], mixed[i]]
	}
	if (mixed.length > 1 && mixed[0] === last) mixed.push(mixed.shift())
	return mixed
}

/** Pone id primero, sin repetirlo. */
export const recent = (ids, id, limit = 12) => [id, ...ids.filter(i => i !== id)].slice(0, limit)

/** Uno de cada lista por vez; cuando una se acaba, sigue la otra. */
export const alternate = (a, b) => [].concat(...Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [...a.slice(i, i + 1), ...b.slice(i, i + 1)]))

/**
 * Elige destacados, una película y una serie por vez: de cada tipo, primero lo que nunca se mostró y después lo que
 * hace más que no aparece. Cada tipo rota por su lado: suele haber muchas menos series, y si no, al mostrarse todas
 * quedarían solo películas. Lo que está en skip no entra nunca.
 */
export function pickFeatured(byType, { skip, shown }, count) {
	const [movies, series] = byType.map(l => leastSeenFirst(l.filter(i => !skip.has(i.Id)), shown))
	return alternate(movies, series).slice(0, count)
}

/**
 * Suma una tanda a los últimos mostrados, del más reciente al más viejo. El segundo queda como el más viejo de la
 * tanda: si la biblioteca es chica y se repiten, cada apertura la encabeza el siguiente.
 */
export function markShown(ids, shown, limit) {
	const [first, ...rest] = ids
	return first ? [first, ...rest.reverse(), ...shown.filter(i => !ids.includes(i))].slice(0, limit) : shown
}

/** Primero lo que nunca se mostró; después, lo que hace más que no aparece. */
export function leastSeenFirst(list, shown) {
	const age = i => { const n = shown.indexOf(i.Id); return n < 0 ? shown.length : n }
	return list.slice().sort((a, b) => age(b) - age(a))
}

/**
 * Cuánto oscurecer arriba según el brillo (percentil 90) de la zona de las pestañas: casi nada en una imagen oscura,
 * bastante en un cielo blanco. A la altura del texto la curva ya bajó al 80 %. data = píxeles RGBA.
 */
export function topShade(data) {
	const light = []
	for (let i = 0; i < data.length; i += 4) light.push((data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11) / 255)
	light.sort((a, b) => a - b)
	const bright = Math.max(.01, light[Math.floor(light.length * .9)])
	return Math.min(.85, Math.max(.2, (1 - .36 / bright) / .8))
}

/** El servidor no garantiza el orden cuando se piden ids sueltos. */
export const inOrder = (list, ids) => list.slice().sort((a, b) => ids.indexOf(a.Id) - ids.indexOf(b.Id))

/** Corrección de subtítulos para mostrar: "+0,5 s". */
export const shiftLabel = ms => (ms ? `${ms > 0 ? '+' : '−'}${t('seconds', decimal((Math.abs(ms) / 1000).toFixed(1)))}` : t('sync_none'))
