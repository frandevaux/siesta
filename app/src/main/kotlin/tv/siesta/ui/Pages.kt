package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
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
	// Debajo entra entera la fila tr(R.string.continue_watching), con sus textos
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
				delay(100)
				if (featured.size < 2 || !hero.hasFocus() || !hero.hasWindowFocus()) continue
				val now = SystemClock.uptimeMillis()
				val waited = now - maxOf(lastTurn, host.lastKey)
				hero.setProgress(waited.toFloat() / AUTO_MS)
				if (waited < AUTO_MS) continue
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
				else Toast.makeText(host, tr(R.string.no_connection), Toast.LENGTH_LONG).show()
			}
			if (again) { loading = null; refresh() }
		}
	}

	private fun show(home: Home) {
		shown = home
		host.showVideos(home.videos)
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
		if (delta != 0) hero.setProgress(0f)
		hero.setDots(featured.size, index, delta)
		// Oculto (con otra pestaña o una ficha adelante) no puede pedir el foco
		if (isShown && atTop && !host.navFocused && !hero.hasFocus()) hero.focus()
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
		host.choose(item.name, listOfNotNull(
			Option(tr(R.string.shuffle), plain = true) { host.play(item, shuffle = true) },
			// Una biblioteca entera no tiene ficha
			if (item.type == "CollectionFolder") null else Option(tr(R.string.view_details), plain = true) { host.open(item) },
			Option(tr(R.string.remove_from_row), plain = true) { host.app.prefs.removeMix(item.id); host.app.changed() },
		))
	}
}

private const val AUTO_MS = 10_000L
private const val AHEAD = 5

/** Desde qué episodio mostrar la fila: el próximo o, si se pidió una [season], el primero sin ver de ella. */
fun startOf(episodes: List<Item>, next: Item?, season: Int?): Int {
	val there = episodes.filter { season != null && it.season == season }
	val e = there.firstOrNull { it.id == next?.id } ?: there.firstOrNull { !it.played } ?: there.firstOrNull() ?: next
	return episodes.indexOfFirst { it.id == e?.id }.coerceAtLeast(0)
}

class DetailPage(host: MainActivity, private var item: Item) : Page(host) {
	private val hero = Hero(host).also(::addView)
	override val header get() = hero
	private val api = host.app.api
	private var next: Item? = null
	private var episodes = emptyList<Item>()
	private var seasonJump: Job? = null
	private var loading: Job? = null
	/** Novedades trae temporadas sueltas: se abre la serie completa, parada en esa. */
	private val openAt = if (item.type == "Season") item.episode else null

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
				Toast.makeText(host, tr(R.string.load_failed, e.message.orEmpty()), Toast.LENGTH_LONG).show()
			}
		}
	}

	private suspend fun load() {
		val id = item.seriesId?.takeIf { item.type == "Season" } ?: item.id
		val series = item.type == "Series" || id != item.id
		val full = scope.async { api.item(id) }
		val similar = scope.async { runCatching { api.similar(id) }.getOrDefault(emptyList()) }
		val episodesAsync = if (series) scope.async { api.episodes(id) } else null
		val nextAsync = if (series) scope.async { runCatching { api.nextUp(id) }.getOrNull() } else null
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
		val start = startOf(episodes, next, openAt)
		val similarRow = Row(tr(R.string.similar), RowStyle.POSTER, if (item.type == "Person" || item.type == "BoxSet") emptyList() else similar.await())
		setRows(buildList {
			val seasons = seasons()
			if (seasons.size > 1) add(Row("", RowStyle.SEASON, seasons, seasons.indexOfFirst { it.season == episodes.getOrNull(start)?.season }.coerceAtLeast(0)))
			add(Row(if (seasons.size > 1) "" else tr(R.string.episodes), RowStyle.EPISODE, episodes, start))
			add(Row(if (item.type == "Person") tr(R.string.in_library) else tr(R.string.in_collection), RowStyle.POSTER, contents))
			add(Row(tr(R.string.cast), RowStyle.PERSON, item.people))
			add(similarRow)
		}.filter { it.items.isNotEmpty() })
		// Al volver de un video la fila conserva su lugar, que puede no ser el del próximo episodio
		row(RowStyle.EPISODE)?.let { markSeason(it.selected) }
	}

	private fun seasons() = episodes.distinctBy { it.season }.map { e ->
		Item(
			id = "s${e.season}", type = "SeasonChip", name = if (e.season == 0) tr(R.string.specials) else tr(R.string.season_n, e.season ?: "?"),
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
				seasonJump = scope.launch { delay(180); showSeason(view) }
			}
			else -> Unit
		}
	}

	private fun showSeason(chips: RowView) {
		val season = chips.row.items[chips.selected].season
		chips.active = chips.selected
		row(RowStyle.EPISODE)?.jump(episodes.indexOfFirst { it.season == season })
	}

	override fun onKey(code: Int): Boolean {
		// Bajar sin esperar a que cambien los episodios: se cambian ya, para no enfocar los de antes
		if (seasonJump?.isActive == true) { seasonJump?.cancel(); row(RowStyle.SEASON)?.let(::showSeason) }
		return super.onKey(code)
	}

	private fun buttons() {
		val pills = ArrayList<Pill>()
		when (item.type) {
			"Person" -> Unit
			"Series" -> pills += Pill(host, next?.let { n ->
				tr(if (n.positionMs > 0) R.string.resume_episode else R.string.play_episode, n.episodeCode.orEmpty()).trim()
			} ?: tr(R.string.play)) { next?.let { host.play(it) } ?: host.play(item) }
			"BoxSet", "Season" -> pills += Pill(host, tr(R.string.play)) { host.play(item) }
			else -> if (item.positionMs > 0) {
				pills += Pill(host, tr(R.string.resume_left, formatRuntime(item.runtimeMs - item.positionMs))) { host.play(item) }
				pills += IconPill(host, Icon.RESTART, tr(R.string.from_start)) { host.play(item, fromStart = true) }
			} else pills += Pill(host, tr(R.string.play)) { host.play(item) }
		}
		// Una temporada dura en pantalla lo que tarda en llegar su serie
		if (item.type == "Season") return hero.setButtons(*pills.toTypedArray())
		if (item.type == "Series" || item.type == "BoxSet") pills += IconPill(host, Icon.MIX, tr(R.string.shuffle)) { host.play(item, shuffle = true) }
		if (item.type != "Person" && item.type != "BoxSet") pills += IconPill(host, Icon.SEEN, if (item.played) tr(R.string.watched) else tr(R.string.mark_watched), item.played) { toggle { on ->
			api.setPlayed(item.id, on); item.played = on; if (on) item.positionMs = 0
		} }
		if (item.isEpisode) item.seriesId?.let { id -> pills += IconPill(host, Icon.SERIES, tr(R.string.go_to_show)) {
			scope.launch { runCatching { api.item(id) }.onSuccess(host::open) }
		} }
		pills += IconPill(host, Icon.HEART, if (item.favorite) tr(R.string.unfavorite) else tr(R.string.favorite), item.favorite) { toggle(played = false) { on ->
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
				Toast.makeText(host, tr(R.string.save_failed), Toast.LENGTH_SHORT).show()
			}
		}
	}

	override fun onItem(row: Row, item: Item) = if (row.style == RowStyle.EPISODE) host.play(item) else if (row.style == RowStyle.SEASON) Unit else host.open(item)
	override fun onItemLong(row: Row, item: Item) = if (row.style == RowStyle.SEASON) Unit else host.open(item)
}
