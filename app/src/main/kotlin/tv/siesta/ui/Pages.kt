package tv.siesta.ui

import android.os.SystemClock
import android.util.Log
import android.widget.Toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import tv.siesta.app
import tv.siesta.data.Home
import tv.siesta.data.HttpError
import tv.siesta.data.Item
import tv.siesta.data.Row
import tv.siesta.data.RowStyle
import tv.siesta.data.TvHome
import tv.siesta.data.pickFeatured

class HomePage(host: MainActivity) : Page(host) {
	private val hero = Hero(host) { host.open(chosen()) }.also(::addView)
	// Debajo entra entera la fila "Seguir viendo", con sus textos
	override val headerHeight = dp(540 - 14) - RowView.heightOf(host, RowStyle.LANDSCAPE)
	override val header get() = hero
	private var featured = emptyList<Item>()
	private var shown: Home? = null
	private var index = 0
	private var loading: Job? = null
	private var again = false
	private var lastTurn = 0L
	/** Título que estaba antes de un cambio automático y cuándo cambió. */
	private var before: Pair<Item, Long>? = null
	private var rolling: Job? = null
	private var rolledAt = 0L
	private var extending: Job? = null
	/** Ya está toda la biblioteca en el carrusel: desde acá da la vuelta. */
	private var complete = false

	init {
		scope.launch {
			host.app.api.cachedHome()?.let(::show)
			refresh()
			// La primera vez hay que saber qué está empezado, para no repetirlo en el carrusel
			if (shown == null) loading?.join()
			roll()
		}
		// Cambia solo mientras nadie toca el control y el foco está en el carrusel
		scope.launch {
			while (true) {
				delay(500)
				val now = SystemClock.uptimeMillis()
				if (featured.size < 2 || !hero.hasFocus() || !hero.hasWindowFocus() || now - maxOf(lastTurn, host.lastKey) < AUTO_MS) continue
				before = featured[index] to now
				lastTurn = now
				turn(1)
			}
		}
	}

	/** Si el título cambió solo justo antes de apretar OK, vale el que se estaba mirando. */
	private fun chosen() = before?.takeIf { SystemClock.uptimeMillis() - it.second < 700 }?.first ?: featured[index]

	override fun refresh() {
		// Un cambio durante la carga puede no estar incluido en ella: se repite al terminar
		if (loading?.isActive == true) { again = true; return }
		loading = scope.launch {
			try {
				again = false
				host.app.api.refreshHome(host.app.prefs.mixes)?.let(::show)
				if (rolling?.isActive != true) {
					val near = featured.subList((index - 2).coerceAtLeast(0), (index + 3).coerceAtMost(featured.size))
					val now = host.app.api.titles(near.map { it.id }).associateBy { it.id }
					feature(featured.map { now[it.id] ?: it })
				}
				shown?.let { host.app.scope.launch { TvHome.sync(host.app, it.upNext, it.recent) } }
			} catch (e: CancellationException) {
				throw e
			} catch (e: Exception) {
				if (e is HttpError && e.code == 401) host.sessionExpired()
				else Toast.makeText(host, "No se pudo conectar con el servidor", Toast.LENGTH_LONG).show()
			}
			if (again) { loading = null; refresh() }
		}
	}

	private fun show(home: Home) {
		shown = home
		setRows(home.rows)
		host.firstContent()
	}

	/** Al volver después de un rato, otra tanda. */
	fun returned() { if (rolledAt != 0L && SystemClock.elapsedRealtime() - rolledAt > 15 * 60_000) roll() }

	/**
	 * Cambia el carrusel. La tanda ya estaba elegida desde la vez anterior, así aparece enseguida y no se ve
	 * primero una y después otra; al mostrarla se elige la que sigue.
	 */
	private fun roll() {
		if (rolling?.isActive == true) return
		rolledAt = SystemClock.elapsedRealtime()
		rolling = scope.launch {
			val api = host.app.api
			val prefs = host.app.prefs
			suspend fun pick() = pickFeatured(api.randomTitles(), prefs.seenFeatured, started())
			try {
				val next = prefs.nextFeatured
				val saved = api.savedTitles(next).ifEmpty { api.titles(next) }.filter { it.id !in started() }
				var now = saved.ifEmpty { pick() }
				if (now.isEmpty()) return@launch
				if (now[0].id == featured.getOrNull(index)?.id) now = now.drop(1) + now[0]
				// Sin esto quedaría a la vista el mismo de antes, si está en las dos tandas
				extending?.cancel()
				featured = emptyList()
				index = 0
				feature(now)
				val ids = now.map { it.id }
				prefs.shownFeatured(ids)
				// Por si la app se cierra o se corta la red antes de elegir la próxima: al menos encabeza otro
				prefs.planFeatured(ids.drop(1) + ids.take(1))
				// Lo guardado puede tener el avance viejo
				feature(api.titles(ids))
				pick().map { it.id }.takeIf { it.isNotEmpty() }?.let { api.saveTitles(it); prefs.planFeatured(it) }
				complete = false
				extend()
			} catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w("Siesta", "No se pudo renovar el carrusel", e) }
		}
	}

	private fun started() = shown?.upNext.orEmpty().flatMap { listOfNotNull(it.id, it.seriesId) }.toSet()

	/** Suma títulos antes de llegar al último, así a la derecha siempre hay otro. Lo elegido para la próxima apertura se reserva. */
	private fun extend() {
		if (complete || extending?.isActive == true || index < featured.size - AHEAD) return
		extending = scope.launch {
			try {
				val prefs = host.app.prefs
				val skip = started() + featured.map { it.id }
				// Vienen al azar: cerca del final de la biblioteca puede tocar una tanda toda repetida
				repeat(4) { n ->
					// Si ya no queda otra cosa, tampoco se reserva nada
					val reserved = if (n < 3) prefs.nextFeatured else emptyList()
					val more = pickFeatured(host.app.api.randomTitles(), prefs.seenFeatured, skip + reserved, 20)
					if (more.isEmpty()) return@repeat
					featured = featured + more
					hero.setDots(featured.size, index)
					return@launch
				}
				complete = true
			} catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w("Siesta", "No se pudo alargar el carrusel", e) }
		}
	}

	private fun feature(items: List<Item>) {
		if (items.isEmpty() || items == featured) return
		val id = featured.getOrNull(index)?.id
		featured = items
		lastTurn = SystemClock.uptimeMillis()
		index = items.indexOfFirst { it.id == id }.coerceAtLeast(0)
		turn(0)
	}

	private fun turn(delta: Int) {
		if (featured.isEmpty()) return
		index = (index + delta).mod(featured.size)
		val item = featured[index]
		if (delta != 0) { host.app.prefs.shownFeatured(listOf(item.id)); if (rolling?.isActive != true) extend() }
		hero.bind(item)
		hero.setDots(featured.size, index)
		if (atTop && !host.navFocused && !hero.hasFocus()) hero.focus()
		setBackdrop(item.backdrop)
	}

	override fun onHeroEdge(delta: Int) {
		val now = SystemClock.uptimeMillis()
		if (now - lastTurn < 350) return
		lastTurn = now
		before = null
		turn(delta)
	}

	override fun onItem(row: Row, item: Item) = if (row.style == RowStyle.LANDSCAPE) host.play(item, shuffle = row.mix) else host.open(item)

	override fun onItemLong(row: Row, item: Item) {
		if (!row.mix) return host.open(item)
		host.choose(item.name, listOf(
			Option("Mezclar", plain = true) { host.play(item, shuffle = true) },
			Option("Ver ficha", plain = true) { host.open(item) },
			Option("Quitar de esta fila", plain = true) { host.app.prefs.removeMix(item.id); host.app.changed() },
		))
	}
}

private const val AUTO_MS = 10_000L
private const val AHEAD = 5

class DetailPage(host: MainActivity, private var item: Item) : Page(host) {
	private val hero = Hero(host).also(::addView)
	override val header get() = hero
	private val api = host.app.api
	private var next: Item? = null
	private var episodes = emptyList<Item>()
	private var seasonJump: Job? = null
	private var loading: Job? = null

	init {
		hero.bind(item)
		buttons()
		setBackdrop(item.backdrop)
		refresh()
	}

	override fun refresh() {
		loading?.cancel()
		loading = scope.launch {
			try { load() } catch (e: CancellationException) { throw e } catch (e: Exception) {
				Toast.makeText(host, "No se pudo cargar: ${e.message}", Toast.LENGTH_LONG).show()
			}
		}
	}

	private suspend fun load() {
		val full = scope.async { api.item(item.id) }
		val similar = scope.async { runCatching { api.similar(item.id) }.getOrDefault(emptyList()) }
		val episodesAsync = if (item.type == "Series") scope.async { api.episodes(item.id) } else null
		val nextAsync = if (item.type == "Series") scope.async { runCatching { api.nextUp(item.id) }.getOrNull() } else null
		val contents = when (item.type) {
			"BoxSet" -> api.children(item.id)
			"Person" -> api.withPerson(item.id)
			else -> emptyList()
		}
		item = full.await()
		episodes = episodesAsync?.await().orEmpty()
		next = nextAsync?.await() ?: episodes.firstOrNull { !it.played } ?: episodes.firstOrNull()
		hero.bind(item)
		buttons()
		setBackdrop(item.backdrop ?: contents.firstNotNullOfOrNull { it.backdrop })
		val start = episodes.indexOfFirst { it.id == next?.id }.coerceAtLeast(0)
		val similarRow = Row("Similares", RowStyle.POSTER, if (item.type == "Person" || item.type == "BoxSet") emptyList() else similar.await())
		setRows(buildList {
			val seasons = seasons()
			if (seasons.size > 1) add(Row("", RowStyle.SEASON, seasons, seasons.indexOfFirst { it.season == episodes.getOrNull(start)?.season }.coerceAtLeast(0)))
			add(Row("Episodios", RowStyle.EPISODE, episodes, start))
			add(Row(if (item.type == "Person") "En tu biblioteca" else "En esta colección", RowStyle.POSTER, contents))
			add(Row("Reparto y equipo", RowStyle.PERSON, item.people))
			add(similarRow)
		}.filter { it.items.isNotEmpty() })
		markSeason(start)
	}

	private fun seasons() = episodes.distinctBy { it.season }.map { e ->
		Item(
			id = "s${e.season}", type = "SeasonChip", name = if (e.season == 0) "Especiales" else "Temporada ${e.season ?: "?"}",
			seriesId = null, seriesName = null, season = e.season, episode = null, year = null, runtimeMs = 0, overview = null,
			genres = emptyList(), rating = null, score = null, critics = null, role = null, primaryTag = null, thumb = null, backdrop = null, logo = null,
			seriesPrimaryTag = null, positionMs = 0, played = false, favorite = false, people = emptyList(), badges = emptyList(), trickplay = null,
		)
	}

	private fun row(style: RowStyle) = rows.firstOrNull { it.row.style == style }

	private fun markSeason(episode: Int) {
		val chips = row(RowStyle.SEASON) ?: return
		val i = chips.row.items.indexOfFirst { it.season == episodes.getOrNull(episode)?.season }
		if (i >= 0 && i != chips.active) { chips.active = i; chips.jump(i) }
	}

	override fun onRow(view: RowView) {
		when (view.row.style) {
			RowStyle.EPISODE -> view.onSelect = ::markSeason
			RowStyle.SEASON -> view.onSelect = { i ->
				seasonJump?.cancel()
				seasonJump = scope.launch {
					delay(180)
					val season = view.row.items[i].season
					view.active = i
					row(RowStyle.EPISODE)?.jump(episodes.indexOfFirst { it.season == season })
				}
			}
			else -> Unit
		}
	}

	private fun buttons() {
		val pills = ArrayList<Pill>()
		when (item.type) {
			"Person" -> Unit
			"Series" -> pills += Pill(host, next?.let { n ->
				(if (n.positionMs > 0) "Continuar " else "Reproducir ") + n.episodeCode.orEmpty()
			}?.trim() ?: "Reproducir") { next?.let { host.play(it) } ?: host.play(item) }
			"BoxSet" -> pills += Pill(host, "Reproducir") { host.play(item) }
			else -> if (item.positionMs > 0) {
				pills += Pill(host, "Continuar · quedan ${formatRuntime(item.runtimeMs - item.positionMs)}") { host.play(item) }
				pills += Pill(host, "Desde el principio") { host.play(item, fromStart = true) }
			} else pills += Pill(host, "Reproducir") { host.play(item) }
		}
		if (item.type == "Series" || item.type == "BoxSet") pills += Pill(host, "Mezclar") { host.play(item, shuffle = true) }
		if (item.type != "Person" && item.type != "BoxSet") pills += Pill(host, if (item.played) "✓  Visto" else "Marcar visto") { toggle { on ->
			api.setPlayed(item.id, on); item.played = on; if (on) item.positionMs = 0
		} }
		if (item.isEpisode) item.seriesId?.let { id -> pills += Pill(host, "Ver la serie") {
			scope.launch { runCatching { api.item(id) }.onSuccess(host::open) }
		} }
		pills += Pill(host, if (item.favorite) "Quitar de favoritos" else "Favorito") { toggle(played = false) { on ->
			api.setFavorite(item.id, on); item.favorite = on
		} }
		hero.setButtons(*pills.toTypedArray())
	}

	private fun toggle(played: Boolean = true, action: suspend (Boolean) -> Unit) {
		scope.launch {
			try {
				action(if (played) !item.played else !item.favorite)
				buttons()
				host.app.changed()
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				Toast.makeText(host, "No se pudo guardar", Toast.LENGTH_SHORT).show()
			}
		}
	}

	override fun onItem(row: Row, item: Item) = if (row.style == RowStyle.EPISODE) host.play(item) else if (row.style == RowStyle.SEASON) Unit else host.open(item)
	override fun onItemLong(row: Row, item: Item) = if (row.style == RowStyle.SEASON) Unit else host.open(item)
}
