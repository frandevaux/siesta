package tv.siesta.data

import tv.siesta.R
import org.json.JSONArray
import org.json.JSONObject

const val TICKS_PER_MS = 10_000L

data class Chapter(val name: String, val startMs: Long)

data class Trickplay(val width: Int, val height: Int, val cols: Int, val rows: Int, val intervalMs: Long)

class Item(
	val id: String,
	val type: String,
	val name: String,
	val seriesId: String?,
	val seriesName: String?,
	val season: Int?,
	val episode: Int?,
	val year: Int?,
	val runtimeMs: Long,
	val overview: String?,
	val genres: List<String>,
	val rating: String?,
	val score: Double?,
	/** De 0 a 100; Jellyfin lo toma de Rotten Tomatoes, si tiene el complemento de OMDb. */
	val critics: Int?,
	val role: String?,
	val primaryTag: String?,
	val thumb: ImageRef?,
	val backdrop: ImageRef?,
	val logo: ImageRef?,
	val seriesPrimaryTag: String?,
	var positionMs: Long,
	var played: Boolean,
	var favorite: Boolean,
	val people: List<Item>,
	val badges: List<String>,
	val trickplay: Trickplay?,
	val chapters: List<Chapter> = emptyList(),
) {
	val isEpisode get() = type == "Episode"
	/** Recitales, videos caseros y musicales: su imagen no suele traer el nombre, como sí el póster de una película. */
	val isVideo get() = type == "Video" || type == "MusicVideo"
	val stableId = id.hashCode().toLong() shl 32 or (type.hashCode().toLong() and 0xffffffffL)
	val progress get() = if (runtimeMs > 0 && positionMs > 0) (positionMs.toFloat() / runtimeMs).coerceIn(0f, 1f) else 0f
	val episodeCode get() = if (season != null && episode != null) tr(R.string.episode_code, season, episode) else null
	val primary get() = primaryTag?.let { ImageRef(id, "Primary", it) }

	/** Imagen apaisada para tarjetas: el fotograma del episodio o el arte del título. */
	val landscape get() = if (isEpisode) primary ?: thumb ?: backdrop else thumb ?: backdrop ?: primary
	private val seriesPoster get() = seriesPrimaryTag?.let { tag -> seriesId?.let { ImageRef(it, "Primary", tag) } }
	val poster get() = if (isEpisode) seriesPoster ?: primary else primary ?: seriesPoster

	/** Nombre para una tarjeta suelta: "Temporada 4" sola no dice de qué serie es. */
	val label get() = if (type == "Season" && seriesName != null) listOfNotNull(episode?.takeIf { it > 0 }?.let { tr(R.string.season_code, it) }, seriesName).joinToString(" · ") else name

	override fun equals(other: Any?) = other is Item && other.id == id && other.positionMs == positionMs &&
		other.played == played && other.primaryTag == primaryTag && other.name == name
	override fun hashCode() = id.hashCode()
}

/** "Artista - Evento" en dos renglones; sin guion, todo en el primero. */
fun twoLines(name: String) = name.split(" - ", limit = 2).map { it.trim() }.let { it[0] to it.getOrElse(1) { "" } }.takeIf { it.first.isNotEmpty() } ?: (name to "")

data class ImageRef(val itemId: String, val type: String, val tag: String)

private fun JSONObject.str(key: String) = if (isNull(key)) null else optString(key).ifEmpty { null }
private fun JSONObject.int(key: String) = if (has(key) && !isNull(key)) optInt(key) else null
fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else List(length()) { getJSONObject(it) }

fun parseItems(json: JSONArray?) = json.objects().map(::parseItem)

fun parseItem(o: JSONObject): Item {
	val id = o.getString("Id")
	val tags = o.optJSONObject("ImageTags")
	val user = o.optJSONObject("UserData")
	val streams = o.optJSONArray("MediaSources")?.optJSONObject(0)?.optJSONArray("MediaStreams").objects()

	fun parent(type: String, idKey: String, tagKey: String): ImageRef? {
		val pid = o.str(idKey) ?: return null
		return o.str(tagKey)?.let { ImageRef(pid, type, it) }
	}

	return Item(
		id = id,
		type = o.optString("Type"),
		name = o.optString("Name"),
		seriesId = o.str("SeriesId"),
		seriesName = o.str("SeriesName"),
		season = o.int("ParentIndexNumber"),
		episode = o.int("IndexNumber"),
		year = o.int("ProductionYear"),
		runtimeMs = o.optLong("RunTimeTicks") / TICKS_PER_MS,
		overview = o.str("Overview"),
		genres = o.optJSONArray("Genres")?.let { a -> List(a.length()) { a.getString(it) } }.orEmpty(),
		rating = o.str("OfficialRating"),
		score = if (o.has("CommunityRating")) o.optDouble("CommunityRating") else null,
		critics = o.int("CriticRating"),
		role = o.str("Role"),
		primaryTag = tags?.str("Primary") ?: o.str("PrimaryImageTag"),
		thumb = tags?.str("Thumb")?.let { ImageRef(id, "Thumb", it) } ?: parent("Thumb", "ParentThumbItemId", "ParentThumbImageTag"),
		backdrop = o.optJSONArray("BackdropImageTags")?.takeIf { it.length() > 0 }?.let { ImageRef(id, "Backdrop", it.getString(0)) }
			?: o.optJSONArray("ParentBackdropImageTags")?.takeIf { it.length() > 0 }
				?.let { a -> o.str("ParentBackdropItemId")?.let { ImageRef(it, "Backdrop", a.getString(0)) } },
		logo = tags?.str("Logo")?.let { ImageRef(id, "Logo", it) } ?: parent("Logo", "ParentLogoItemId", "ParentLogoImageTag"),
		seriesPrimaryTag = o.str("SeriesPrimaryImageTag"),
		positionMs = (user?.optLong("PlaybackPositionTicks") ?: 0) / TICKS_PER_MS,
		played = user?.optBoolean("Played") ?: false,
		favorite = user?.optBoolean("IsFavorite") ?: false,
		people = o.optJSONArray("People").objects().distinctBy { it.optString("Id") }.take(16).map {
			parseItem(it.put("Type", "Person"))
		},
		badges = badges(streams),
		trickplay = parseTrickplay(o),
		chapters = o.optJSONArray("Chapters").objects().mapIndexed { i, c ->
			Chapter(c.optString("Name").ifEmpty { tr(R.string.chapter_n, i + 1) }, c.optLong("StartPositionTicks") / TICKS_PER_MS)
		},
	)
}

private fun badges(streams: List<JSONObject>): List<String> {
	val video = streams.firstOrNull { it.optString("Type") == "Video" } ?: return emptyList()
	val audio = streams.firstOrNull { it.optString("Type") == "Audio" }
	val width = video.optInt("Width")
	val range = video.optString("VideoRangeType")
	return listOfNotNull(
		when { width >= 3000 -> "4K"; width >= 1200 -> "HD"; else -> null },
		when { range.startsWith("DOVI") -> "Dolby Vision"; range.startsWith("HDR10") -> "HDR"; range == "HLG" -> "HLG"; else -> null },
		when (audio?.optInt("Channels") ?: 0) { 8 -> "7.1"; 6 -> "5.1"; else -> null },
		if (streams.any { it.optString("Type") == "Subtitle" }) "CC" else null,
	)
}

private fun parseTrickplay(o: JSONObject): Trickplay? {
	val sources = o.optJSONObject("Trickplay") ?: return null
	val source = sources.keys().asSequence().firstOrNull()?.let(sources::optJSONObject) ?: return null
	val t = source.keys().asSequence().mapNotNull(source::optJSONObject).minByOrNull { it.optInt("Width") } ?: return null
	return Trickplay(t.optInt("Width"), t.optInt("Height"), t.optInt("TileWidth"), t.optInt("TileHeight"), t.optLong("Interval"))
		.takeIf { it.width > 0 && it.height > 0 && it.cols > 0 && it.rows > 0 && it.intervalMs > 0 }
}
