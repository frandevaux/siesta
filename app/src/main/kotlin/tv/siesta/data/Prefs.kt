package tv.siesta.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlin.reflect.KProperty

/** Preferencias de esta tele. */
class Prefs(context: Context) {
	private val store: SharedPreferences = context.getSharedPreferences("prefs", Context.MODE_PRIVATE)

	private inner class Value<T : Any>(private val default: T) {
		@Suppress("UNCHECKED_CAST")
		operator fun getValue(o: Any?, p: KProperty<*>): T = store.all[p.name] as? T ?: default
		operator fun setValue(o: Any?, p: KProperty<*>, v: T) = store.edit {
			when (v) { is String -> putString(p.name, v); is Int -> putInt(p.name, v); is Boolean -> putBoolean(p.name, v); is Float -> putFloat(p.name, v) }
		}
	}

	/** Vacío = apagados. */
	var subtitleLanguage by Value("")
	var subtitleSize by Value(1f)
	/** "ask", "auto" u "off". */
	var intros by Value("ask")
	var back by Value(10)
	var forward by Value(30)
	var maxMbps by Value(200)
	var matchRate by Value(false)

	/** Orden elegido en cada pestaña, según los tipos que muestra. */
	fun sort(types: String) = sortNamed(store.getString("sort $types", null))
	fun setSort(types: String, sort: Sort) = store.edit { putString("sort $types", sort.name) }

	/** Archivos que ExoPlayer no puede abrir directo: la próxima vez se piden reempaquetados de entrada. */
	fun needsRemux(id: String) = id in store.getStringSet(REMUX, null).orEmpty()
	fun setNeedsRemux(id: String) = store.edit { putStringSet(REMUX, store.getStringSet(REMUX, null).orEmpty() + id) }

	/** Lo último que se mezcló, para tenerlo a mano en Inicio. */
	private var mixed by Value("")
	val mixes get() = mixed.split(',').filter { it.isNotEmpty() }
	fun addMix(id: String) { mixed = recent(mixes, id).joinToString(",") }
	fun removeMix(id: String) { mixed = (mixes - id).joinToString(",") }
	fun clearMixes() { mixed = "" }

	/** Carrusel: lo último que se mostró y la tanda ya elegida para la próxima vez. */
	private var seen by Value("")
	private var upcoming by Value("")
	val seenFeatured get() = seen.split(',').filter { it.isNotEmpty() }
	val nextFeatured get() = upcoming.split(',').filter { it.isNotEmpty() }
	fun shownFeatured(ids: List<String>) { seen = markSeen(seenFeatured, ids).joinToString(",") }
	fun planFeatured(ids: List<String>) { upcoming = ids.joinToString(",") }
	fun clearFeatured() { seen = ""; upcoming = "" }

	private companion object { const val REMUX = "remux" }
}

/** Lo guardado por otra versión puede no existir más. */
fun sortNamed(name: String?) = Sort.entries.firstOrNull { it.name == name } ?: Sort.NAME

/** Pone [id] primero, sin repetirlo. */
fun recent(ids: List<String>, id: String, limit: Int = 12) = (listOf(id) + (ids - id)).take(limit)

data class DisplayRate(val id: Int, val width: Int, val height: Int, val rate: Float)

/**
 * Modo de pantalla que muestra el video sin tirones: misma frecuencia, o un múltiplo que reparta parejo.
 * No cambia la resolución actual, para que la tele tarde menos en acomodarse.
 */
fun bestRate(modes: List<DisplayRate>, current: DisplayRate, fps: Float): DisplayRate? {
	if (fps < 10) return null
	fun error(m: DisplayRate) = listOf(1f, 2f, 2.5f).minOf { kotlin.math.abs(m.rate - fps * it) }
	return modes.filter { it.width == current.width && it.height == current.height && error(it) < .06f }
		.minWithOrNull(compareBy({ (error(it) * 100).toInt() }, { it.rate }))
}


const val FEATURED = 6

/**
 * Lo mostrado, de lo más reciente a lo más viejo. El primero de la tanda es el que más se vio y los demás van al
 * revés: así, en una biblioteca chica, cada vez encabeza el siguiente.
 */
fun markSeen(seen: List<String>, shown: List<String>) = (shown.take(1) + shown.drop(1).reversed() + (seen - shown.toSet())).take(300)

/** Elige la próxima tanda del carrusel: primero lo que no se mostró y después lo que hace más que no aparece. */
fun pickFeatured(candidates: List<Item>, seen: List<String>, skip: Set<String>, count: Int = FEATURED): List<Item> {
	// Cada tipo rota por su lado: suele haber muchas menos series, y si no, al mostrarse todas quedarían solo películas
	val (series, movies) = candidates.filter { it.backdrop != null && it.id !in skip }
		.sortedByDescending { seen.indexOf(it.id).let { i -> if (i < 0) Int.MAX_VALUE else i } }.partition { it.type == "Series" }
	return alternate(movies, series).take(count)
}

/** Una de cada una mientras alcance, para que las películas no tapen a las series. */
fun <T> alternate(a: List<T>, b: List<T>) = List(maxOf(a.size, b.size)) { listOfNotNull(a.getOrNull(it), b.getOrNull(it)) }.flatten()
