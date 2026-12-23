import en from './texts/en.js'
import es from './texts/es.js'

const LANGUAGES = { en, es }

/** Idioma de la interfaz: el de la tele si está traducido; si no, inglés. */
export let language = 'en'
export function setLanguage(code) {
	const short = (code || '').toLowerCase().split(/[-_]/)[0]
	language = Object.keys(LANGUAGES).includes(short) ? short : 'en'
}
setLanguage(navigator.language)

/** Texto de la interfaz; {0}, {1}… se reemplazan por los datos. */
export const t = (key, ...data) => LANGUAGES[language][key].replace(/\{(\d)\}/g, (_, i) => data[i])

/** Número ya redondeado, con la coma o el punto del idioma. */
export const decimal = n => (language === 'es' ? String(n).replace('.', ',') : String(n))
