package tv.siesta.player

import tv.siesta.R
import tv.siesta.data.tr
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.util.LruCache
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Request
import tv.siesta.app
import tv.siesta.data.Item
import tv.siesta.ui.DotsPill
import tv.siesta.ui.Fonts
import tv.siesta.ui.Pill
import tv.siesta.ui.TEXT
import tv.siesta.ui.TEXT_2
import tv.siesta.ui.dp
import tv.siesta.ui.label

fun clock(ms: Long): String {
	val s = ms.coerceAtLeast(0) / 1000
	return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

/** Línea de tiempo fina con tiempos y miniatura (trickplay) mientras se busca. */
class Timeline(context: Context, private val scope: CoroutineScope) : View(context) {
	var position = 0L
	var duration = 0L
	var buffered = 0L
	var paused = false
	var scrubbing = false
	private var preview: Bitmap? = null
	private val tiles = LruCache<Int, ByteArray>(4)
	private var job: Job? = null
	private var wanted = -1

	private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
	private val image = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
	private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Fonts.medium; textSize = context.dp(13f); fontFeatureSettings = "tnum" }
	private val frame = RectF()
	private val clip = Path()

	init { isFocusable = true; isFocusableInTouchMode = true }

	fun reset() { tiles.evictAll(); clearPreview() }
	fun clearPreview() { job?.cancel(); wanted = -1; preview = null; invalidate() }

	/** Decodifica solo el recuadro pedido: la lámina entera ocuparía más de 20 MB. */
	fun loadPreview(item: Item, ms: Long) {
		val t = item.trickplay ?: return
		val n = (ms / t.intervalMs).toInt()
		if (n == wanted) return
		wanted = n
		job?.cancel()
		job = scope.launch {
			val bitmap = withContext(Dispatchers.IO) {
				runCatching {
					val per = t.cols * t.rows
					val bytes = tiles[n / per] ?: context.app.api.http.newCall(Request.Builder().url(context.app.api.trickplay(item.id, t, n / per)).build())
						.execute().use { if (it.isSuccessful) it.body?.bytes() else null }?.also { tiles.put(n / per, it) } ?: return@runCatching null
					val x = n % per % t.cols * t.width
					val y = n % per / t.cols * t.height
					@Suppress("DEPRECATION")
					val decoder = BitmapRegionDecoder.newInstance(bytes, 0, bytes.size, false) ?: return@runCatching null
					decoder.decodeRegion(Rect(x, y, x + t.width, y + t.height), BitmapFactory.Options()).also { decoder.recycle() }
				}.getOrNull()
			}
			if (bitmap != null) { preview = bitmap; invalidate() }
		}
	}

	override fun onDraw(canvas: Canvas) {
		if (duration <= 0) return
		val barY = height - dp(30f)
		val h = if (isFocused) dp(6f) else dp(4f)
		val w = width.toFloat()
		fun bar(end: Float, color: Int) { fill.color = color; canvas.drawRoundRect(0f, barY - h / 2, end, barY + h / 2, h / 2, h / 2, fill) }
		val x = (position.toFloat() / duration).coerceIn(0f, 1f) * w
		bar(w, 0x40FFFFFF)
		bar((buffered.toFloat() / duration).coerceIn(0f, 1f) * w, 0x40FFFFFF)
		bar(x.coerceAtLeast(h), Color.WHITE)
		if (scrubbing) { fill.color = Color.WHITE; canvas.drawRoundRect(x - dp(1.5f), barY - dp(9f), x + dp(1.5f), barY + dp(9f), dp(1.5f), dp(1.5f), fill) }

		val y = barY + dp(22f)
		val now = clock(position)
		val nowW = text.measureText(now)
		val left = "-" + clock(duration - position)
		val leftW = text.measureText(left)
		text.color = TEXT_2
		canvas.drawText(left, w - leftW, y, text)
		text.color = TEXT
		val tx = (x - nowW / 2).coerceIn(0f, w - leftW - nowW - dp(20f))
		canvas.drawText(now, tx, y, text)
		if (paused) {
			val px = tx + nowW + dp(8f)
			canvas.drawRect(px, y - dp(9f), px + dp(3f), y, text)
			canvas.drawRect(px + dp(5f), y - dp(9f), px + dp(8f), y, text)
		}

		val p = preview
		if (scrubbing && p != null) {
			val pw = dp(208f)
			val ph = pw * p.height / p.width
			val px = (x - pw / 2).coerceIn(0f, w - pw)
			frame.set(px, barY - dp(20f) - ph, px + pw, barY - dp(20f))
			clip.rewind()
			clip.addRoundRect(frame, dp(8f), dp(8f), Path.Direction.CW)
			canvas.save()
			canvas.clipPath(clip)
			canvas.drawBitmap(p, null, frame, image)
			canvas.restore()
		}
	}
}

/** Barra inferior: título, línea de tiempo y botones, con un panel para elegir pistas. */
class Controls(context: Context, scope: CoroutineScope) : LinearLayout(context) {
	val timeline = Timeline(context, scope)
	private val title = context.label(26f, Fonts.display)
	private val subtitle = context.label(15f, Fonts.medium, TEXT_2)
	private val names = LinearLayout(context).apply { orientation = VERTICAL }
	private val buttons = LinearLayout(context).apply { clipChildren = false; clipToPadding = false }

	init {
		orientation = VERTICAL
		gravity = Gravity.BOTTOM
		clipChildren = false
		clipToPadding = false
		setPadding(dp(48), dp(90), dp(48), dp(28))
		background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0, 0x99000000.toInt(), 0xD9000000.toInt()))
		names.addView(subtitle)
		names.addView(title, LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(3) })
		addView(names)
		addView(timeline, LayoutParams(MATCH_PARENT, dp(44)))
		addView(buttons, LayoutParams(MATCH_PARENT, dp(38)).apply { topMargin = dp(8) })
	}

	override fun hasOverlappingRendering() = false

	fun setTitle(item: Item) {
		title.text = item.name
		subtitle.text = if (item.isEpisode) listOfNotNull(item.seriesName, item.episodeCode).joinToString("  ·  ") else item.year?.toString().orEmpty()
	}

	/** [more] va aparte, a la derecha. */
	fun setButtons(items: List<Pair<String, () -> Unit>>, more: () -> Unit) {
		val focused = pills.indexOfFirst { it.isFocused }
		buttons.removeAllViews()
		for ((label, action) in items) buttons.addView(Pill(context, label) { action() }.apply { textSize = 13f; setPadding(dp(18), 0, dp(18), 0) },
			LayoutParams(WRAP_CONTENT, MATCH_PARENT).apply { rightMargin = dp(10) })
		buttons.addView(View(context), LayoutParams(0, 0, 1f))
		buttons.addView(DotsPill(context, tr(R.string.more_options), more), LayoutParams(dp(38), MATCH_PARENT))
		if (focused >= 0) pills[focused.coerceAtMost(pills.size - 1)].requestFocus()
	}

	private val pills get() = (0 until buttons.childCount).map(buttons::getChildAt).filterIsInstance<Pill>()

	fun scrubbing(on: Boolean) {
		timeline.scrubbing = on
		names.alpha = if (on) 0f else 1f
		if (!on) timeline.clearPreview()
	}

	fun moveButton(d: Int) = pills.run { getOrNull(indexOfFirst { it.isFocused }.also { if (it < 0) return } + d)?.requestFocus(); Unit }
	/** Mientras carga todavía no hay botones. */
	fun focusButtons() { pills.firstOrNull()?.requestFocus() }
}
