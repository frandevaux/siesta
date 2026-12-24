export const LATIN = 'es-419'
export const CASTILIAN = 'es-ES'

const SHORT = {
	spa: 'es', esp: 'es', eng: 'en', por: 'pt', fre: 'fr', fra: 'fr', ita: 'it', ger: 'de', deu: 'de', jpn: 'ja', kor: 'ko',
}

/** El servidor informa el idioma con dos o tres letras según el archivo. */
export function sameLanguage(a, b) {
	const norm = s => { const l = (s || '').toLowerCase().split(/[-_]/)[0]; return SHORT[l] || l }
	return !!a && norm(a) === norm(b)
}

const LATIN_NAME = /\b(latin[oa]?|latam|lat|latinoamerica\w*|hispanoamerica\w*|mexic\w*|argentin\w*|419)\b/
const CASTILIAN_NAME = /\b(castellano|castilian|espana|spain|europe\w*|iberic\w*)\b/
const FORCED_NAME = /\b(forzad\w*|forced)\b/
const EXTRA_NAME = /\b(comentari\w*|commentary|audiodescri\w*|descripti\w*|descripcion)\b/

const bare = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * Idioma de una pista, separando el español latino del de España. Casi todos los archivos marcan los dos como
 * "spa" y la diferencia está solo en el título. Las reglas son las mismas que en Languages.kt.
 */
export function spokenLanguage(language, title) {
	const name = bare(title).toLowerCase()
	if (!sameLanguage(language, 'es')) {
		const unknown = !language || ['und', 'lat'].includes(language.toLowerCase())
		return unknown && LATIN_NAME.test(name) ? LATIN : language
	}
	const region = language.split(/[-_]/)[1]
	if (region) return region.toUpperCase() === 'ES' ? CASTILIAN : LATIN
	if (LATIN_NAME.test(name) || /\bLA\b/.test(bare(title))) return LATIN
	return CASTILIAN_NAME.test(name) ? CASTILIAN : 'es'
}

/**
 * La mejor pista ({ language, title, forced }) en el idioma pedido, o null si no hay. Las completas van antes que las
 * forzadas y las comentadas; si se pidió español de una región y no está, sirve cualquier otro español.
 */
export function inLanguage(tracks, wanted) {
	if (!wanted) return null
	const regional = wanted === LATIN || wanted === CASTILIAN
	const score = t => {
		const name = bare(t.title).toLowerCase()
		const spoken = spokenLanguage(t.language, t.title)
		const partial = t.forced || FORCED_NAME.test(name) || EXTRA_NAME.test(name)
		return (partial ? 10 : 0) + (!regional || spoken === wanted ? 0 : spoken === 'es' ? 1 : 2)
	}
	return tracks.filter(t => sameLanguage(spokenLanguage(t.language, t.title), wanted))
		.reduce((best, t) => (best && score(best) <= score(t) ? best : t), null)
}

/**
 * Pistas de audio del archivo en el orden en que las enumera la tele. LG pone primero la predeterminada (medido en
 * webOS 26); si los idiomas que informa coinciden solo con el orden del archivo, vale ese.
 */
export function tvOrder(audio, tracks) {
	const main = audio.find(a => a.main)
	const mainFirst = main ? [main, ...audio.filter(a => a !== main)] : audio
	const fits = list => list.every((a, i) => !a.language || !tracks[i].language || sameLanguage(a.language, tracks[i].language))
	return !fits(mainFirst) && fits(audio) ? audio : mainFirst
}
