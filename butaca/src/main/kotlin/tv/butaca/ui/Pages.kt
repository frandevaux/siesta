package tv.butaca.ui

import android.os.SystemClock
import android.widget.Toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import tv.butaca.app
import tv.butaca.data.Home
import tv.butaca.data.HttpError
import tv.butaca.data.Item
import tv.butaca.data.Row
import tv.butaca.data.RowStyle
import tv.butaca.data.TvHome

class HomePage(host: MainActivity) : Page(host) {
	private val hero = Hero(host).also(::addView)
	override val header get() = hero
	private var featured = emptyList<Item>()
	private var upNext = emptyList<Item>()
	private var index = 0
	private var loading: Job? = null
	private var again = false
	private var lastTurn = 0L

	init {
		scope.launch {
			host.app.api.cachedHome()?.let(::show)
			refresh()
		}
	}

	override fun refresh() {
		// Un cambio durante la carga puede no estar incluido en ella: se repite al terminar
		if (loading?.isActive == true) { again = true; return }
		loading = scope.launch {
			try {
				again = false
				host.app.api.refreshHome(host.app.prefs.mixes)?.let(::show)
				val items = upNext
				host.app.scope.launch { TvHome.sync(host.app, items) }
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
		val id = featured.getOrNull(index)?.id
		featured = home.featured
		upNext = home.upNext
		index = featured.indexOfFirst { it.id == id }.coerceAtLeast(0)
		setRows(home.rows)
		turn(0)
		host.firstContent()
	}

	private fun turn(delta: Int) {
		if (featured.isEmpty()) return
		index = (index + delta).mod(featured.size)
		val item = featured[index]
		if (hero.buttons.childCount == 0) {
			hero.setButtons(
				Pill(host, "Reproducir") { host.play(featured[index]) },
				Pill(host, "Más información") { host.open(featured[index]) },
			)
			if (!host.navFocused) hero.focusButton()
		}
		hero.bind(item)
		hero.setDots(featured.size, index)
		setBackdrop(item.backdrop)
	}

	override fun onHeroEdge(delta: Int) {
		val now = SystemClock.uptimeMillis()
		if (now - lastTurn < 350) return
		lastTurn = now
		turn(delta)
		hero.focusButton(if (delta > 0) 0 else hero.buttons.childCount - 1)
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
			genres = emptyList(), rating = null, score = null, role = null, primaryTag = null, thumb = null, backdrop = null, logo = null,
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
