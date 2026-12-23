package tv.siesta.data

import java.text.Normalizer

const val LATIN = "es-419"
const val CASTILIAN = "es-ES"

/** El servidor informa el idioma con dos o tres letras según el archivo. */
fun sameLanguage(a: String?, b: String?): Boolean {
	fun norm(s: String?) = when (val l = s?.lowercase()?.split('-', '_')?.first()) {
		"spa", "esp", "es" -> "es"; "eng", "en" -> "en"; "por", "pt" -> "pt"; "fre", "fra", "fr" -> "fr"; "ita", "it" -> "it"
		"ger", "deu", "de" -> "de"; "jpn", "ja" -> "ja"; "kor", "ko" -> "ko"; else -> l
	}
	return !a.isNullOrEmpty() && norm(a) == norm(b)
}

private val LATIN_NAME = Regex("""\b(latin[oa]?|latam|lat|latinoamerica\w*|hispanoamerica\w*|mexic\w*|argentin\w*|419)\b""")
private val CASTILIAN_NAME = Regex("""\b(castellano|castilian|espana|spain|europe\w*|iberic\w*)\b""")
private val FORCED_NAME = Regex("""\b(forzad\w*|forced)\b""")
private val EXTRA_NAME = Regex("""\b(comentari\w*|commentary|audiodescri\w*|descripti\w*|descripcion)\b""")

private fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

/**
 * Idioma de una pista, separando el español latino del de España. Casi todos los archivos marcan los dos como
 * "spa" y la diferencia está solo en el título.
 */
fun spokenLanguage(language: String?, title: String): String? {
	val name = plain(title)
	val unknown = language.isNullOrEmpty() || language.lowercase() in setOf("und", "lat")
	if (!sameLanguage(language, "es")) return if (unknown && LATIN_NAME.containsMatchIn(name)) LATIN else language
	val region = language!!.split('-', '_').getOrNull(1)?.uppercase()
	return when {
		region == "ES" -> CASTILIAN
		region != null -> LATIN
		LATIN_NAME.containsMatchIn(name) || Regex("""\bLA\b""").containsMatchIn(title) -> LATIN
		CASTILIAN_NAME.containsMatchIn(name) -> CASTILIAN
		else -> "es"
	}
}

/** Lo que hace falta de una pista para elegirla por idioma. */
interface Spoken { val language: String?; val title: String; val forced: Boolean }

/**
 * La mejor pista en el idioma pedido, o null si no hay. Las completas van antes que las forzadas y las comentadas;
 * si se pidió español de una región y no está, sirve cualquier otro español.
 */
fun <T : Spoken> List<T>.inLanguage(wanted: String?): T? {
	if (wanted.isNullOrEmpty()) return null
	fun partial(t: T) = plain(t.title).let { t.forced || FORCED_NAME.containsMatchIn(it) || EXTRA_NAME.containsMatchIn(it) }
	fun distance(t: T): Int = when (spokenLanguage(t.language, t.title)) {
		wanted -> 0
		"es" -> 1
		else -> 2
	}
	return filter { sameLanguage(spokenLanguage(it.language, it.title), wanted) }
		.minWithOrNull(compareBy({ partial(it) }, { if (wanted == LATIN || wanted == CASTILIAN) distance(it) else 0 }))
}
