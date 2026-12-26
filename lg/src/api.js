import { inOrder, parseItem, parseItems, TICKS_PER_MS, videoTab, VIDEOS } from './models.js'
import { mixes, session } from './prefs.js'
import { t } from './texts.js'

export class HttpError extends Error {
	constructor(code) { super(t('server_answered', code)); this.code = code }
}

export const SORTS = [
	{ key: 'SortName', text: 'sort_name', order: 'Ascending' },
	{ key: 'DateCreated,SortName', text: 'sort_added' },
	{ key: 'PremiereDate,SortName', text: 'sort_released' },
	// Los recitales y videos caseros no tienen puntaje
	{ key: 'CriticRating,SortName', text: 'sort_critics', rated: true },
	{ key: 'CommunityRating,SortName', text: 'sort_rating', rated: true },
	{ key: 'Random', text: 'sort_random' },
]

/** De menor a mayor trabajo para el servidor: archivo tal cual, reempaquetado, recodificado. */
export const DIRECT = 0, REMUX = 1, TRANSCODE = 2

const row = (title, style, items) => ({ title, style, items, start: 0 })
const filled = rows => rows.filter(r => r.items.length)

export function url(path, query = {}) {
	const q = Object.entries(query).filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
	return session.server + path + (q ? `?${q}` : '')
}

/** Las direcciones que arma el servidor (transcodificado, subtítulos) vienen relativas. */
export const absolute = path => (/^https?:/.test(path) ? path : session.server + path)

export const image = (ref, w, h, quality = 88) => url(`/Items/${ref.itemId}/Images/${ref.type}`, {
	fillWidth: w, fillHeight: h, quality, tag: ref.tag, format: ref.type === 'Logo' ? 'Webp' : 'Jpg',
})

/** Las credenciales van solo a direcciones del servidor configurado. */
export async function request(method, address, { body, keepalive = false, timeout = 30000 } = {}) {
	const headers = {}
	if (session.server && address.startsWith(session.server + '/')) headers.Authorization = session.authHeader
	if (body) headers['Content-Type'] = 'application/json'
	const abort = new AbortController()
	const timer = setTimeout(() => abort.abort(), timeout)
	try {
		const r = await fetch(address, { method, headers, body: body && JSON.stringify(body), keepalive, signal: abort.signal })
		if (!r.ok) throw new HttpError(r.status)
		// El tiempo límite cubre también la descarga del cuerpo
		const data = await r.arrayBuffer()
		return new Response(data, { headers: { 'Content-Type': r.headers.get('Content-Type') || '' } })
	} catch (e) {
		if (e.name === 'AbortError') throw new Error(t('server_slow'))
		throw e
	} finally { clearTimeout(timer) }
}

const get = async (path, query) => (await request('GET', url(path, query))).json()
const post = async (path, query, body) => {
	const text = await (await request('POST', url(path, query), { body })).text()
	return text ? JSON.parse(text) : null
}
/** Si la sesión se cerró con una carga por la mitad, los pedidos que faltan no salen. */
const user = () => {
	if (!session.loggedIn) throw new Error(t('signed_out'))
	return { userId: session.userId }
}
const items = async (path, query) => parseItems((await get(path, { ...user(), ...query })).Items)

// Sesión

export const publicInfo = async (server, timeout = 8000) => (await request('GET', `${server}/System/Info/Public`, { timeout })).json()
export const quickConnectStart = () => post('/QuickConnect/Initiate')
export const quickConnectReady = async secret => (await get('/QuickConnect/Connect', { secret })).Authenticated
/** Las dos devuelven la credencial; la contraseña no se guarda en ningún lado. */
export const quickConnectLogin = secret => post('/Users/AuthenticateWithQuickConnect', {}, { Secret: secret })
export const passwordLogin = (name, password) => post('/Users/AuthenticateByName', {}, { Username: name, Pw: password })
export const signOut = () => post('/Sessions/Logout').catch(() => {})

// Biblioteca

const IMAGES = { enableImageTypes: 'Primary,Backdrop,Thumb,Logo', imageTypeLimit: 1 }
const CARD = { ...IMAGES, enableTotalRecordCount: false }

async function homeData() {
	const list = async (path, query) => (await get(path, { ...user(), ...CARD, ...query })).Items || []
	const isVideos = v => ['homevideos', 'musicvideos'].includes(v.CollectionType)
	const libraries = async () => {
		const views = (await get('/UserViews', user())).Items.filter(v => ['movies', 'tvshows'].includes(v.CollectionType) || isVideos(v))
		const latest = await Promise.all(views.map(async v => ({
			name: v.Name,
			items: await get('/Items/Latest', {
				...user(), ...IMAGES, parentId: v.Id, limit: 18, fields: 'Overview,Genres',
				includeItemTypes: isVideos(v) ? VIDEOS : null, // sin esto pueden venir fotos y carpetas
			}),
		})))
		return { latest, videos: views.filter(isVideos).map(v => ({ id: v.Id, name: v.Name })) }
	}
	const ids = mixes()
	const [resume, next, { latest, videos }, sets, fav, mix] = await Promise.all([
		list('/UserItems/Resume', { limit: 12, mediaTypes: 'Video' }),
		list('/Shows/NextUp', { limit: 12, enableResumable: false }),
		libraries(),
		list('/Items', { includeItemTypes: 'BoxSet', recursive: true, sortBy: 'SortName', limit: 30 }),
		list('/Items', { includeItemTypes: `Movie,Series,${VIDEOS}`, recursive: true, filters: 'IsFavorite', sortBy: 'SortName', limit: 40 }),
		ids.length ? list('/Items', { ids: ids.join(',') }) : [],
	])
	return { resume, next, latest, videos, sets, fav, mix: inOrder(mix, ids) }
}

/** La pestaña de videos, para nombrarlos igual en la búsqueda. */
let videos = null

export function parseHome(o) {
	// Como "A continuación" de Apple: lo empezado y el próximo episodio, juntos
	const resume = parseItems(o.resume)
	const started = new Set(resume.map(i => i.seriesId).filter(Boolean))
	const upNext = resume.concat(parseItems(o.next).filter(i => !started.has(i.seriesId)))
	const latest = o.latest.map(l => ({ name: l.name, items: parseItems(l.items) }))
	const rows = filled([
		row(t('continue_watching'), 'landscape', upNext),
		{ ...row(t('background_row'), 'landscape', parseItems(o.mix)), mix: true },
		...latest.map(l => row(t('latest_in', l.name), 'poster', l.items)),
		row(t('favorites'), 'poster', parseItems(o.fav)),
		row(t('collections'), 'poster', parseItems(o.sets)),
	])
	videos = videoTab(o.videos)
	return { upNext, rows, videos }
}

/** Títulos de un tipo al azar con fondo, para el carrusel de Inicio. */
export const randomTitles = async (type, unplayed) => (await get('/Items', {
	...user(), ...CARD, includeItemTypes: type, recursive: true, sortBy: 'Random', imageTypes: 'Backdrop', fields: 'Overview,Genres',
	limit: 60, isPlayed: unplayed ? false : null,
})).Items || []

let lastHome = null
const homeKey = () => `home-${session.userId}`

/** Última versión guardada, para dibujar Inicio sin esperar a la red. */
export function cachedHome() {
	try {
		const json = localStorage.getItem(homeKey())
		if (!json) return null
		const home = parseHome(JSON.parse(json))
		lastHome = json
		return home
	} catch (e) { return null }
}

/** Devuelve null si no cambió nada desde la última vez. */
export async function refreshHome() {
	const { token } = session
	const data = await homeData()
	if (session.token !== token) return null
	const json = JSON.stringify(data)
	if (json === lastHome) return null
	const home = parseHome(data)
	lastHome = json
	try { localStorage.setItem(homeKey(), json) } catch (e) { localStorage.removeItem(homeKey()) }
	return home
}
export const forgetHome = () => { lastHome = null }

export const item = async id => parseItem(await get(`/Items/${id}`, user()))

export async function episodes(seriesId) {
	const all = await items(`/Shows/${seriesId}/Episodes`, { ...IMAGES, fields: 'Overview', isMissing: false })
	return all.filter(e => e.season !== 0).concat(all.filter(e => e.season === 0)) // los especiales, al final
}

/** Biblioteca completa: todos los títulos de esos types o, con parent, solo los de esa biblioteca. */
export const library = ({ types, parent }, sort = SORTS[0], genre, unplayed) => items('/Items', {
	...CARD, parentId: parent, includeItemTypes: types, recursive: true, sortBy: sort.key, sortOrder: sort.order || 'Descending',
	genres: genre, filters: unplayed ? 'IsUnplayed' : null,
})

/** Cambia cuando se agrega o se saca algo del servidor. Es un solo pedido chico, para repetir cada tanto. */
export async function libraryMark() {
	const r = await get('/Items', {
		...user(), includeItemTypes: `Movie,Series,Episode,BoxSet,${VIDEOS}`, recursive: true, sortBy: 'DateCreated', sortOrder: 'Descending',
		limit: 1, enableImages: false, enableUserData: false,
	})
	return `${r.TotalRecordCount} ${((r.Items || [])[0] || {}).Id}`
}

export const genres = async ({ types, parent }) => (await items('/Genres', { parentId: parent, includeItemTypes: types, sortBy: 'SortName' })).map(g => g.name)

export async function search(text) {
	const [found, people] = await Promise.all([
		items('/Items', { ...CARD, searchTerm: text, recursive: true, includeItemTypes: `Movie,Series,BoxSet,Episode,${VIDEOS}`, limit: 80, fields: 'Overview' }),
		items('/Persons', { searchTerm: text, limit: 16 }),
	])
	const of = type => found.filter(i => i.type === type)
	return filled([
		row(t('movies'), 'poster', of('Movie')), row(t('shows'), 'poster', of('Series')),
		row(videos ? videos.name : t('videos'), 'poster', found.filter(i => i.isVideo)), row(t('collections'), 'poster', of('BoxSet')),
		row(t('episodes'), 'landscape', of('Episode')), row(t('people'), 'person', people.filter(p => p.primary)),
	])
}

/** Capítulos para mezclar: sin especiales, salvo que no haya otra cosa. */
export async function shufflable(seriesId) {
	const all = await episodes(seriesId)
	const regular = all.filter(e => e.season !== 0)
	return regular.length ? regular : all
}

/** Primero lo empezado de esa serie; si no hay nada, el próximo sin ver. */
export async function nextUp(seriesId) {
	const started = await items('/UserItems/Resume', { parentId: seriesId, limit: 1, mediaTypes: 'Video' })
	return started[0] || (await items('/Shows/NextUp', { seriesId, limit: 1, enableResumable: true }))[0] || null
}

export async function episodeAfter(e) {
	if (!e.seriesId) return null
	const two = await items(`/Shows/${e.seriesId}/Episodes`, { startItemId: e.id, limit: 2, isMissing: false })
	return two.find(x => x.id !== e.id) || null
}

export const similar = id => items(`/Items/${id}/Similar`, { limit: 14 })
export const children = id => items('/Items', { ...CARD, parentId: id, sortBy: 'PremiereDate,SortName', fields: 'Overview,Genres' })

/** Todo lo reproducible de una colección, abriendo las series en episodios. */
export async function playable(setId) {
	const lists = await Promise.all((await children(setId)).map(it => {
		if (it.type === 'Series') return shufflable(it.id)
		if (it.isVideo || ['Movie', 'Episode'].includes(it.type)) return [it]
		return items('/Items', { parentId: it.id, recursive: true, includeItemTypes: `Movie,Episode,${VIDEOS}`, sortBy: 'SortName' })
	}))
	return [].concat(...lists)
}

export const withPerson = id => items('/Items', {
	...CARD, personIds: id, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'PremiereDate', sortOrder: 'Descending',
})

export const setPlayed = (id, on) => request(on ? 'POST' : 'DELETE', url(`/UserPlayedItems/${id}`, user()))
export const setFavorite = (id, on) => request(on ? 'POST' : 'DELETE', url(`/UserFavoriteItems/${id}`, user()))

// Reproducción

/** Sin source el servidor ignora audio y subtitle, y usa las pistas por defecto del usuario. */
export const playbackInfo = (id, { profile, startMs, audio, subtitle, source, mode, bitrate }) => post(`/Items/${id}/PlaybackInfo`, user(), {
	UserId: session.userId,
	DeviceProfile: profile,
	MaxStreamingBitrate: bitrate,
	StartTimeTicks: Math.round(startMs * TICKS_PER_MS),
	AudioStreamIndex: audio ?? undefined,
	SubtitleStreamIndex: subtitle,
	MediaSourceId: source,
	EnableDirectPlay: mode === DIRECT,
	EnableDirectStream: mode !== TRANSCODE,
	EnableTranscoding: true,
	AllowVideoStreamCopy: mode !== TRANSCODE,
	AllowAudioStreamCopy: mode !== TRANSCODE,
	AutoOpenLiveStream: true,
})

let reports = Promise.resolve()

/** En fila: el "fin" nunca puede llegar antes que el avance anterior. */
export function report(event, body) {
	reports = reports.then(() => request('POST', url(`/Sessions/Playing${event}`), { body, keepalive: true, timeout: 10000 }))
		.catch(e => console.warn('No se pudo informar el avance', e))
	return reports
}

/** El servidor corta una conversión si pasa un minuto sin noticias, por ejemplo en pausa. */
export const keepEncoding = playSessionId => request('POST', url('/Sessions/Playing/Ping', { playSessionId })).catch(() => {})

/** Libera la conversión del servidor cuando no se informa el fin de la reproducción. */
export const stopEncoding = playSessionId =>
	request('DELETE', url('/Videos/ActiveEncodings', { deviceId: session.deviceId, playSessionId }), { keepalive: true }).catch(() => {})

export const segments = async id => ((await get(`/MediaSegments/${id}`)).Items || [])
	.map(s => ({ type: s.Type, startMs: s.StartTicks / TICKS_PER_MS, endMs: s.EndTicks / TICKS_PER_MS }))
	.filter(s => s.endMs - s.startMs >= 3000)

export const trickplayTile = async (id, t, tile) => (await request('GET', url(`/Videos/${id}/Trickplay/${t.width}/${tile}.jpg`))).blob()
