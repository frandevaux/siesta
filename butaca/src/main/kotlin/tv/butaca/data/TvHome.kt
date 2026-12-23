package tv.butaca.data

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.tv.TvContract
import android.media.tv.TvContract.Channels
import android.media.tv.TvContract.PreviewPrograms
import android.media.tv.TvContract.WatchNextPrograms
import android.util.Log
import androidx.core.graphics.drawable.toBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import tv.butaca.R
import tv.butaca.ui.MainActivity

/** Lo que ya está publicado en el inicio de la tele. [visible] es falso cuando el usuario lo sacó de ahí. */
class Published(val row: Long, val item: String, val positionMs: Long, val visible: Boolean = true)
class WatchNextPlan(val delete: List<Long>, val insert: List<Item>, val update: List<Pair<Long, Item>>)

/** Lo que el usuario sacó no vuelve a aparecer hasta que lo siga mirando. */
fun planWatchNext(old: List<Published>, items: List<Item>): WatchNextPlan {
	val byId = old.associateBy { it.item }
	val ids = items.map { it.id }.toSet()
	val moved = items.mapNotNull { i -> byId[i.id]?.takeIf { it.positionMs != i.positionMs }?.let { it to i } }
	// Una entrada oculta no se puede volver a mostrar: se borra y se crea de nuevo
	val (update, recreate) = moved.partition { (o, _) -> o.visible }
	return WatchNextPlan(
		delete = old.filter { it.item !in ids || byId[it.item] !== it }.map { it.row } + recreate.map { it.first.row },
		insert = items.filter { i -> i.id !in byId || recreate.any { it.second === i } },
		update = update.map { (o, i) -> o.row to i },
	)
}

/**
 * Copia "Seguir viendo" al inicio de la tele, por dos caminos: la fila propia del sistema, que Google TV
 * reserva para algunas apps, y un canal de Butaca, que se muestra siempre.
 */
object TvHome {
	private const val LIMIT = 10
	private val lock = Mutex()

	suspend fun sync(context: Context, items: List<Item>) = withContext(Dispatchers.IO) {
		lock.withLock {
			val wanted = items.take(LIMIT)
			// Hay equipos sin una u otra; la app funciona igual
			attempt { watchNext(context, wanted) }
			attempt { channel(context, wanted) }
			attempt { Art.trim(context, wanted.mapNotNull { it.landscape }) }
		}
	}

	private inline fun attempt(f: () -> Unit) = try { f() } catch (e: Exception) {
		Log.w("Butaca", "No se pudo actualizar el inicio de la tele", e)
		Unit
	}

	private fun watchNext(context: Context, items: List<Item>) {
		val resolver = context.contentResolver
		fun uri(row: Long) = ContentUris.withAppendedId(WatchNextPrograms.CONTENT_URI, row)
		val old = resolver.query(WatchNextPrograms.CONTENT_URI, arrayOf(WatchNextPrograms._ID, WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID,
			WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, WatchNextPrograms.COLUMN_BROWSABLE), null, null, null)
			?.use { c -> buildList { while (c.moveToNext()) add(Published(c.getLong(0), c.getString(1).orEmpty(), c.getLong(2), c.getInt(3) != 0)) } }.orEmpty()
		val plan = planWatchNext(old, items)
		val now = System.currentTimeMillis()
		fun values(i: Item) = program(context, i).apply {
			put(WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, if (i.positionMs > 0) WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE else WatchNextPrograms.WATCH_NEXT_TYPE_NEXT)
			// La tele ordena por fecha: se escalona para respetar el orden de la app
			put(WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, now - items.indexOf(i) * 1000L)
		}
		for (row in plan.delete) resolver.delete(uri(row), null, null)
		for (i in plan.insert) resolver.insert(WatchNextPrograms.CONTENT_URI, values(i))
		for ((row, i) in plan.update) resolver.update(uri(row), values(i), null, null)
	}

	private fun channel(context: Context, items: List<Item>) {
		val resolver = context.contentResolver
		val id = resolver.query(Channels.CONTENT_URI, arrayOf(Channels._ID), null, null, null)?.use { if (it.moveToFirst()) it.getLong(0) else null }
			?: if (items.isEmpty()) return else createChannel(context) ?: return
		val programs = TvContract.buildPreviewProgramsUriForChannel(id)
		val old = resolver.query(programs, arrayOf(PreviewPrograms.COLUMN_INTERNAL_PROVIDER_ID, PreviewPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS,
			PreviewPrograms.COLUMN_WEIGHT), null, null, null)
			?.use { c -> buildList { while (c.moveToNext()) add(Triple(c.getString(0), c.getLong(1), c.getInt(2))) } }.orEmpty()
		if (old.sortedByDescending { it.third }.map { it.first to it.second } == items.map { it.id to it.positionMs }) return
		resolver.delete(programs, null, null)
		resolver.bulkInsert(PreviewPrograms.CONTENT_URI, items.mapIndexed { n, i -> program(context, i).apply {
			put(PreviewPrograms.COLUMN_CHANNEL_ID, id)
			put(PreviewPrograms.COLUMN_WEIGHT, LIMIT - n)
		} }.toTypedArray())
	}

	private fun createChannel(context: Context): Long? {
		val id = context.contentResolver.insert(Channels.CONTENT_URI, ContentValues().apply {
			put(Channels.COLUMN_TYPE, Channels.TYPE_PREVIEW)
			put(Channels.COLUMN_DISPLAY_NAME, context.getString(R.string.app_name))
			put(Channels.COLUMN_APP_LINK_INTENT_URI, open(context, null))
		})?.let(ContentUris::parseId) ?: return null
		context.contentResolver.openOutputStream(TvContract.buildChannelLogoUri(id))?.use {
			context.getDrawable(R.drawable.icon)!!.toBitmap(160, 160).compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it)
		}
		// El primer canal de cada app se muestra sin preguntar; después decide el usuario
		TvContract.requestChannelBrowsable(context, id)
		return id
	}

	private fun open(context: Context, id: String?) = Intent(Intent.ACTION_VIEW).setClass(context, MainActivity::class.java)
		.apply { if (id != null) putExtra(MainActivity.PLAY, id) }.toUri(Intent.URI_INTENT_SCHEME)

	/** Las dos tablas comparten el nombre de estas columnas. */
	private fun program(context: Context, i: Item) = ContentValues().apply {
		put(PreviewPrograms.COLUMN_TYPE, if (i.isEpisode) PreviewPrograms.TYPE_TV_EPISODE else PreviewPrograms.TYPE_MOVIE)
		put(PreviewPrograms.COLUMN_INTERNAL_PROVIDER_ID, i.id)
		put(PreviewPrograms.COLUMN_TITLE, i.seriesName ?: i.name)
		if (i.isEpisode) {
			put(PreviewPrograms.COLUMN_EPISODE_TITLE, i.name)
			i.season?.let { put(PreviewPrograms.COLUMN_SEASON_DISPLAY_NUMBER, it.toString()) }
			i.episode?.let { put(PreviewPrograms.COLUMN_EPISODE_DISPLAY_NUMBER, it.toString()) }
		}
		i.landscape?.let { put(PreviewPrograms.COLUMN_POSTER_ART_URI, Art.uri(it).toString()) }
		put(PreviewPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, PreviewPrograms.ASPECT_RATIO_16_9)
		put(PreviewPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, i.positionMs)
		put(PreviewPrograms.COLUMN_DURATION_MILLIS, i.runtimeMs)
		put(PreviewPrograms.COLUMN_INTENT_URI, open(context, i.id))
	}
}
