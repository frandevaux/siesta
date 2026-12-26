package tv.siesta.data

import tv.siesta.R
import androidx.annotation.StringRes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

class HttpError(val code: Int) : IOException(tr(R.string.server_answered, code))

enum class Sort(val key: String, @StringRes private val text: Int) {
	NAME("SortName", R.string.sort_name), ADDED("DateCreated,SortName", R.string.sort_added), YEAR("PremiereDate,SortName", R.string.sort_released),
	CRITICS("CriticRating,SortName", R.string.sort_critics), SCORE("CommunityRating,SortName", R.string.sort_rating), RANDOM("Random", R.string.sort_random);

	val label get() = tr(text)
	/** Los recitales y videos caseros no tienen puntaje. */
	val rated get() = this == CRITICS || this == SCORE
}

enum class RowStyle { LANDSCAPE, POSTER, EPISODE, PERSON, SEASON }
data class Row(val title: String, val style: RowStyle, val items: List<Item>, val start: Int = 0, val mix: Boolean = false)
data class Home(val rows: List<Row>, val upNext: List<Item>, val recent: List<Item>, val videos: Library? = null)

/** Videos que no son películas ni episodios: recitales, videos caseros, videos musicales. */
const val VIDEOS = "Video,MusicVideo"

/** Lo que muestra una grilla: todos los títulos de esos [types] o, con [parent], solo los de esa biblioteca. */
data class Library(val types: String, val parent: String? = null, val name: String = "")

private val VIDEO_LIBRARIES = setOf("homevideos", "musicvideos")

/** Pestaña para las bibliotecas de videos, por id y nombre: una lleva su propio nombre; si hay varias, van juntas. */
fun videoTab(views: List<Pair<String, String>>): Library? = when (views.size) {
	0 -> null
	1 -> Library(VIDEOS, views[0].first, views[0].second)
	else -> Library(VIDEOS, null, tr(R.string.videos))
}

/** De menor a mayor trabajo para el servidor: archivo tal cual, reempaquetado, recodificado. */
enum class Mode { DIRECT, REMUX, TRANSCODE }

/**
 * Hace un pedido de reproducción diciendo de qué archivo es. El principal lleva el mismo id que el título;
 * si no fuera así, se averigua cuál es y se vuelve a pedir.
 */
suspend fun askFile(file: String, ask: suspend (String?) -> JSONObject): JSONObject {
	fun JSONObject.first() = optJSONArray("MediaSources")?.optJSONObject(0)
	val info = ask(file)
	if (info.first() != null) return info
	val any = ask(null)
	return any.first()?.optString("Id")?.takeIf { it.isNotEmpty() }?.let { ask(it) } ?: any
}

data class Segment(val type: String, val startMs: Long, val endMs: Long)

/** Cliente mínimo de Jellyfin: solo los pedidos y campos que la app muestra. */
class Api(private val session: Session, private val cache: File) {
	/** Agrega las credenciales únicamente a los pedidos dirigidos al servidor configurado. */
	val http: OkHttpClient = OkHttpClient.Builder()
		.connectTimeout(8, TimeUnit.SECONDS)
		.readTimeout(30, TimeUnit.SECONDS)
		.addInterceptor { chain ->
			val request = chain.request()
			chain.proceed(if (isServer(request.url)) request.newBuilder().header("Authorization", session.authHeader).build() else request)
		}
		.build()

	private fun isServer(url: HttpUrl) = runCatching {
		val base = session.server.toHttpUrl()
		base.host == url.host && base.port == url.port
	}.getOrDefault(false)

	fun url(path: String, vararg query: Pair<String, Any?>): String =
		(session.server.trimEnd('/') + path).toHttpUrl().newBuilder().apply {
			for ((k, v) in query) if (v != null) addQueryParameter(k, v.toString())
		}.build().toString()

	/** Las direcciones que arma el servidor (transcodificado, subtítulos) vienen relativas. */
	fun absolute(path: String) = if (path.startsWith("http")) path else session.server.trimEnd('/') + path

	fun image(ref: ImageRef, width: Int, height: Int) = url(
		"/Items/${ref.itemId}/Images/${ref.type}",
		"fillWidth" to width, "fillHeight" to height, "quality" to 88, "tag" to ref.tag,
		"format" to if (ref.type == "Logo") "Webp" else "Jpg",
	)

	fun trickplay(itemId: String, t: Trickplay, tile: Int) = url("/Videos/$itemId/Trickplay/${t.width}/$tile.jpg")

	private suspend fun call(method: String, url: String, body: JSONObject? = null): String = withContext(Dispatchers.IO) {
		val payload = if (method == "POST") (body?.toString() ?: "").toRequestBody("application/json".toMediaType()) else null
		http.newCall(Request.Builder().url(url).method(method, payload).build()).execute().use {
			if (!it.isSuccessful) throw HttpError(it.code)
			it.body?.string().orEmpty()
		}
	}

	private suspend fun get(path: String, vararg query: Pair<String, Any?>) = call("GET", url(path, *query))
	private suspend fun items(path: String, vararg query: Pair<String, Any?>) =
		parseItems(JSONObject(get(path, *query)).optJSONArray("Items"))

	// Sesión

	/** Falla si ahí no hay un Jellyfin. */
	suspend fun publicInfo(server: String) = JSONObject(call("GET", "$server/System/Info/Public")).also { it.getString("Id") }

	suspend fun quickConnectStart(): Pair<String, String> =
		JSONObject(call("POST", url("/QuickConnect/Initiate"))).let { it.getString("Code") to it.getString("Secret") }

	suspend fun quickConnectReady(secret: String) =
		JSONObject(get("/QuickConnect/Connect", "secret" to secret)).optBoolean("Authenticated")

	suspend fun quickConnectLogin(secret: String) =
		authenticate("/Users/AuthenticateWithQuickConnect", JSONObject().put("Secret", secret))

	/** La contraseña no se guarda: el servidor devuelve la credencial que usa la app. */
	suspend fun passwordLogin(name: String, password: String) =
		authenticate("/Users/AuthenticateByName", JSONObject().put("Username", name).put("Pw", password))

	private suspend fun authenticate(path: String, body: JSONObject) {
		val r = JSONObject(call("POST", url(path), body))
		session.login(r.getString("AccessToken"), r.getJSONObject("User").getString("Id"))
	}

	// Biblioteca

	private val cardParams = arrayOf<Pair<String, Any?>>(
		"enableImageTypes" to "Primary,Backdrop,Thumb,Logo", "imageTypeLimit" to 1, "enableTotalRecordCount" to false,
	)

	private suspend fun homeJson(mixes: List<String>): String = coroutineScope {
		val user = session.userId
		val resume = async { get("/UserItems/Resume", "userId" to user, "limit" to 12, "mediaTypes" to "Video", *cardParams) }
		val next = async { get("/Shows/NextUp", "userId" to user, "limit" to 12, "enableResumable" to false, *cardParams) }
		val views = JSONObject(get("/UserViews", "userId" to user)).optJSONArray("Items").objects()
			.filter { it.optString("CollectionType") in setOf("movies", "tvshows") + VIDEO_LIBRARIES }
		fun videos(v: JSONObject) = v.optString("CollectionType") in VIDEO_LIBRARIES
		val latest = views.map { v ->
			async {
				JSONObject().put("name", v.optString("Name")).put("items", JSONArray(get(
					"/Items/Latest", "userId" to user, "parentId" to v.getString("Id"), "limit" to 18,
					"includeItemTypes" to if (videos(v)) VIDEOS else null, // sin esto pueden venir fotos y carpetas
					*cardParams.copyOfRange(0, 2),
				)))
			}
		}.awaitAll()
		val sets = async {
			get("/Items", "userId" to user, "includeItemTypes" to "BoxSet", "recursive" to true,
				"sortBy" to "SortName", "limit" to 30, *cardParams)
		}
		val favorites = async {
			get("/Items", "userId" to user, "includeItemTypes" to "Movie,Series,$VIDEOS", "recursive" to true, "filters" to "IsFavorite",
				"sortBy" to "SortName", "limit" to 40, *cardParams)
		}
		// Todas las bibliotecas juntas, para el inicio de la tele: por separado no se sabe cuál es más nuevo
		val recent = async {
			get("/Items/Latest", "userId" to user, "includeItemTypes" to "Movie,Episode", "limit" to 20, *cardParams.copyOfRange(0, 2))
		}
		val mix = async {
			if (mixes.isEmpty()) JSONArray() else JSONObject(get("/Items", "userId" to user, "ids" to mixes.joinToString(","), *cardParams))
				.optJSONArray("Items").objects().sortedBy { mixes.indexOf(it.optString("Id")) }.let(::JSONArray)
		}
		JSONObject()
			.put("mix", mix.await())
			.put("recent", JSONArray(recent.await()))
			.put("fav", JSONObject(favorites.await()).optJSONArray("Items"))
			.put("resume", JSONObject(resume.await()).optJSONArray("Items"))
			.put("next", JSONObject(next.await()).optJSONArray("Items"))
			.put("latest", JSONArray(latest))
			.put("videos", JSONArray(views.filter(::videos).map { JSONObject().put("id", it.getString("Id")).put("name", it.optString("Name")) }))
			.put("sets", JSONObject(sets.await()).optJSONArray("Items"))
			.toString()
	}

	private fun parseHome(json: String): Home {
		val o = JSONObject(json)
		// Como "A continuación" de Apple: lo empezado y el próximo episodio, juntos
		val resume = parseItems(o.optJSONArray("resume"))
		val started = resume.mapNotNull { it.seriesId }.toSet()
		val upNext = resume + parseItems(o.optJSONArray("next")).filter { it.seriesId !in started }
		val latest = o.optJSONArray("latest").objects().map { it.optString("name") to parseItems(it.optJSONArray("items")) }
		val rows = buildList {
			add(Row(tr(R.string.continue_watching), RowStyle.LANDSCAPE, upNext))
			add(Row(tr(R.string.background_row), RowStyle.LANDSCAPE, parseItems(o.optJSONArray("mix")), mix = true))
			for ((name, items) in latest) add(Row(tr(R.string.latest_in, name), RowStyle.POSTER, items))
			add(Row(tr(R.string.favorites), RowStyle.POSTER, parseItems(o.optJSONArray("fav"))))
			add(Row(tr(R.string.collections), RowStyle.POSTER, parseItems(o.optJSONArray("sets"))))
		}.filter { it.items.isNotEmpty() }
		videos = videoTab(o.optJSONArray("videos").objects().map { it.getString("id") to it.optString("name") })
		return Home(rows, upNext, parseItems(o.optJSONArray("recent")), videos)
	}

	private val homeFile get() = File(cache, "home-${session.userId}.json")
	private var lastHome: String? = null
	/** La pestaña de videos, para nombrarlos igual en la búsqueda. */
	@Volatile private var videos: Library? = null

	/** Última versión guardada, para dibujar Inicio sin esperar a la red. */
	suspend fun cachedHome(): Home? = withContext(Dispatchers.IO) {
		runCatching { homeFile.takeIf { it.exists() }?.readText()?.let { json -> parseHome(json).also { lastHome = json } } }.getOrNull()
	}

	/** Devuelve null si no cambió nada desde la última vez. */
	suspend fun refreshHome(mixes: List<String>): Home? = withContext(Dispatchers.IO) {
		val json = homeJson(mixes)
		if (json == lastHome) return@withContext null
		parseHome(json).also {
			lastHome = json
			runCatching { cache.mkdirs(); homeFile.writeText(json) }
		}
	}

	/** Al azar, para el carrusel: lo que falta ver y, si no alcanza, también lo visto. */
	suspend fun randomTitles(): List<Item> = coroutineScope {
		suspend fun ask(type: String, played: Boolean?) = items("/Items", "userId" to session.userId, "includeItemTypes" to type, "recursive" to true,
			"sortBy" to "Random", "imageTypes" to "Backdrop", "isPlayed" to played, "limit" to 60, "fields" to "Overview,Genres", *cardParams)
		suspend fun both(played: Boolean?): List<Item> {
			val movies = async { ask("Movie", played) }
			val series = async { ask("Series", played) }
			return movies.await() + series.await()
		}
		val fresh = both(false)
		if (fresh.size >= FEATURED) fresh else (fresh + both(null)).distinctBy { it.id }
	}

	/** Los pedidos, en ese orden y con sus datos al día; los borrados no vuelven. */
	suspend fun titles(ids: List<String>): List<Item> = if (ids.isEmpty()) emptyList() else parseTitles(titlesJson(ids), ids)

	private suspend fun titlesJson(ids: List<String>) =
		get("/Items", "userId" to session.userId, "ids" to ids.joinToString(","), "fields" to "Overview,Genres", *cardParams)
	private fun parseTitles(json: String, ids: List<String>) = parseItems(JSONObject(json).optJSONArray("Items")).filter { it.id in ids }.sortedBy { ids.indexOf(it.id) }
	private val titlesFile get() = File(cache, "titles-${session.userId}.json")

	/** Deja esos títulos en la tele, para mostrarlos después sin esperar a la red. */
	suspend fun saveTitles(ids: List<String>) {
		val json = titlesJson(ids)
		withContext(Dispatchers.IO) { cache.mkdirs(); titlesFile.writeText(json) }
	}
	suspend fun savedTitles(ids: List<String>): List<Item> = withContext(Dispatchers.IO) { runCatching { parseTitles(titlesFile.readText(), ids) }.getOrDefault(emptyList()) }

	suspend fun item(id: String) = withContext(Dispatchers.IO) { parseItem(JSONObject(get("/Items/$id", "userId" to session.userId))) }

	suspend fun episodes(seriesId: String) = withContext(Dispatchers.IO) {
		items("/Shows/$seriesId/Episodes", "userId" to session.userId, "fields" to "Overview", "isMissing" to false, *cardParams.copyOfRange(0, 2))
			.sortedBy { it.season == 0 } // los especiales, al final
	}

	/** Biblioteca completa. */
	suspend fun library(lib: Library, sort: Sort = Sort.NAME, genre: String? = null, unplayed: Boolean = false) = withContext(Dispatchers.IO) {
		items("/Items", "userId" to session.userId, "parentId" to lib.parent, "includeItemTypes" to lib.types, "recursive" to true,
			"sortBy" to sort.key, "sortOrder" to if (sort == Sort.NAME) "Ascending" else "Descending",
			"genres" to genre, "filters" to if (unplayed) "IsUnplayed" else null, *cardParams)
	}

	/** Cambia cuando se agrega o se saca algo del servidor. Es un solo pedido chico, para repetir cada tanto. */
	suspend fun libraryMark(): String = JSONObject(get("/Items", "userId" to session.userId, "includeItemTypes" to "Movie,Series,Episode,BoxSet,$VIDEOS",
		"recursive" to true, "sortBy" to "DateCreated", "sortOrder" to "Descending", "limit" to 1, "enableImages" to false, "enableUserData" to false))
		.let { "${it.optInt("TotalRecordCount")} ${it.optJSONArray("Items")?.optJSONObject(0)?.optString("Id")}" }

	suspend fun genres(lib: Library): List<String> = withContext(Dispatchers.IO) {
		items("/Genres", "userId" to session.userId, "parentId" to lib.parent, "includeItemTypes" to lib.types, "sortBy" to "SortName").map { it.name }
	}

	suspend fun search(text: String): List<Row> = coroutineScope {
		val found = async {
			items("/Items", "userId" to session.userId, "searchTerm" to text, "recursive" to true,
				"includeItemTypes" to "Movie,Series,BoxSet,Episode,$VIDEOS", "limit" to 80, "fields" to "Overview", *cardParams)
		}
		val people = async { items("/Persons", "userId" to session.userId, "searchTerm" to text, "limit" to 16) }
		fun of(types: String) = found.getCompleted().filter { it.type in types.split(',') }
		found.await()
		listOf(
			Row(tr(R.string.movies), RowStyle.POSTER, of("Movie")), Row(tr(R.string.shows), RowStyle.POSTER, of("Series")),
			Row(videos?.name ?: tr(R.string.videos), RowStyle.POSTER, of(VIDEOS)),
			Row(tr(R.string.collections), RowStyle.POSTER, of("BoxSet")), Row(tr(R.string.episodes), RowStyle.LANDSCAPE, of("Episode")),
			Row(tr(R.string.people), RowStyle.PERSON, people.await().filter { it.primaryTag != null }),
		).filter { it.items.isNotEmpty() }
	}

	suspend fun signOut() { runCatching { call("POST", url("/Sessions/Logout")) } }

	/** Capítulos para mezclar: sin especiales, salvo que no haya otra cosa. */
	suspend fun shufflable(seriesId: String) = episodes(seriesId).let { all -> all.filter { it.season != 0 }.ifEmpty { all } }

	/** Primero lo empezado de esa serie; si no hay nada, el próximo sin ver. */
	suspend fun nextUp(seriesId: String) =
		items("/UserItems/Resume", "userId" to session.userId, "parentId" to seriesId, "limit" to 1, "mediaTypes" to "Video").firstOrNull() ?: items("/Shows/NextUp", "userId" to session.userId, "seriesId" to seriesId, "limit" to 1, "enableResumable" to true).firstOrNull()

	suspend fun episodeAfter(e: Item): Item? = e.seriesId?.let { series ->
		items("/Shows/$series/Episodes", "userId" to session.userId, "startItemId" to e.id, "limit" to 2, "isMissing" to false)
			.firstOrNull { it.id != e.id }
	}

	suspend fun similar(id: String) = items("/Items/$id/Similar", "userId" to session.userId, "limit" to 14)

	suspend fun children(setId: String) = items("/Items", "userId" to session.userId, "parentId" to setId,
		"sortBy" to "PremiereDate,SortName", "fields" to "Overview,Genres", *cardParams)

	/** Todo lo reproducible de una colección, abriendo las series en episodios. */
	suspend fun playable(setId: String): List<Item> = children(setId).flatMap {
		when (it.type) {
			"Series" -> shufflable(it.id)
			"Movie", "Episode", "Video", "MusicVideo" -> listOf(it)
			else -> items("/Items", "userId" to session.userId, "parentId" to it.id, "recursive" to true,
				"includeItemTypes" to "Movie,Episode,$VIDEOS", "sortBy" to "SortName")
		}
	}

	suspend fun withPerson(personId: String) = items("/Items", "userId" to session.userId, "personIds" to personId,
		"recursive" to true, "includeItemTypes" to "Movie,Series", "sortBy" to "PremiereDate", "sortOrder" to "Descending", *cardParams)

	suspend fun setPlayed(id: String, on: Boolean) =
		call(if (on) "POST" else "DELETE", url("/UserPlayedItems/$id", "userId" to session.userId))

	suspend fun setFavorite(id: String, on: Boolean) =
		call(if (on) "POST" else "DELETE", url("/UserFavoriteItems/$id", "userId" to session.userId))

	// Reproducción

	/** Sin [source] el servidor ignora [audio] y [subtitle], y usa las pistas por defecto del usuario. */
	suspend fun playbackInfo(id: String, profile: JSONObject, startMs: Long, audio: Int?, subtitle: Int, source: String?, mode: Mode, bitrate: Int) =
		JSONObject(call("POST", url("/Items/$id/PlaybackInfo", "userId" to session.userId), JSONObject().apply {
			put("UserId", session.userId)
			put("DeviceProfile", profile)
			put("MaxStreamingBitrate", bitrate)
			put("StartTimeTicks", startMs * TICKS_PER_MS)
			if (audio != null) put("AudioStreamIndex", audio)
			put("SubtitleStreamIndex", subtitle)
			if (source != null) put("MediaSourceId", source)
			put("EnableDirectPlay", mode == Mode.DIRECT)
			put("EnableDirectStream", mode != Mode.TRANSCODE)
			put("EnableTranscoding", true)
			put("AllowVideoStreamCopy", mode != Mode.TRANSCODE)
			put("AllowAudioStreamCopy", mode != Mode.TRANSCODE)
			put("AutoOpenLiveStream", true)
		}))

	private val reports = Mutex()

	/** En fila: el "fin" nunca puede llegar antes que el avance anterior. */
	suspend fun report(event: String, body: JSONObject) {
		try {
			reports.withLock { call("POST", url("/Sessions/Playing$event"), body) }
		} catch (e: CancellationException) {
			throw e
		} catch (e: Exception) {
			android.util.Log.w("Siesta", "No se pudo informar el avance", e)
		}
	}

	/** El servidor corta una conversión si pasa un minuto sin noticias, por ejemplo en pausa. */
	suspend fun keepEncoding(playSession: String) { runCatching { call("POST", url("/Sessions/Playing/Ping", "playSessionId" to playSession)) } }

	/** Libera la conversión del servidor cuando no se informa el fin de la reproducción. */
	suspend fun stopEncoding(playSession: String) {
		runCatching { call("DELETE", url("/Videos/ActiveEncodings", "deviceId" to session.deviceId, "playSessionId" to playSession)) }
	}

	suspend fun segments(id: String): List<Segment> = runCatching {
		JSONObject(get("/MediaSegments/$id")).optJSONArray("Items").objects().map {
			Segment(it.optString("Type"), it.optLong("StartTicks") / TICKS_PER_MS, it.optLong("EndTicks") / TICKS_PER_MS)
		}.filter { it.endMs - it.startMs >= 3000 }
	}.getOrDefault(emptyList())
}
