package tv.butaca.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.BitmapDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.ImageView
import android.widget.LinearLayout
import coil3.request.Disposable
import coil3.request.ImageRequest
import coil3.toBitmap
import tv.butaca.app
import tv.butaca.data.Item

/** Bloque principal: logo o título, datos, sinopsis y botones, sobre el fondo. */
class Hero(context: Context) : LinearLayout(context), Header {
	override val view: View get() = this
	private val logo = ImageView(context).apply {
		adjustViewBounds = true
		maxWidth = dp(330)
		maxHeight = dp(96)
		scaleType = ImageView.ScaleType.FIT_START
	}
	private val title = context.label(42f, Fonts.display, lines = 2).apply { letterSpacing = -.02f; setLineSpacing(0f, .95f) }
	private val episode = context.label(18f, Fonts.semibold)
	private val meta = context.label(14f, Fonts.medium, TEXT_2)
	private val overview = context.label(14.5f, Fonts.regular, TEXT_2, 3).apply { setLineSpacing(0f, 1.18f) }
	val buttons = LinearLayout(context).apply { clipChildren = false; clipToPadding = false }
	private val dots = Dots(context)
	private val appear = Spring(1f, 11f, .01f) { v -> alpha = v * dim }
	private var dim = 1f
	private var logoRequest: Disposable? = null
	private var shown: String? = null

	init {
		orientation = VERTICAL
		gravity = Gravity.BOTTOM or Gravity.START
		clipChildren = false
		clipToPadding = false
		setPadding(dp(RowView.SIDE), 0, dp(RowView.SIDE), dp(26))
		fun add(v: View, top: Int, width: Int = WRAP_CONTENT, height: Int = WRAP_CONTENT) =
			addView(v, LayoutParams(width, height).apply { topMargin = dp(top) })
		add(logo, 0)
		add(title, 0, dp(560))
		add(episode, 12, dp(480))
		add(meta, 12)
		add(overview, 8, dp(470))
		add(buttons, 18, LayoutParams.MATCH_PARENT, dp(42))
		addView(dots, LayoutParams(LayoutParams.MATCH_PARENT, dp(6)).apply { topMargin = dp(16); bottomMargin = -dp(10) })
		dots.visibility = GONE
	}

	override fun hasOverlappingRendering() = false

	override fun fade(amount: Float) {
		dim = 1 - amount.coerceIn(0f, 1f)
		alpha = appear.value * dim
		val v = if (dim < .01f) INVISIBLE else VISIBLE
		if (visibility != v) visibility = v
	}

	fun setDots(count: Int, current: Int) {
		dots.visibility = if (count > 1) VISIBLE else GONE
		dots.count = count
		dots.current = current
		dots.invalidate()
	}

	fun setButtons(vararg pills: Pill) {
		val focused = (0 until buttons.childCount).firstOrNull { buttons.getChildAt(it).isFocused }
		buttons.removeAllViews()
		for (p in pills) buttons.addView(p, LayoutParams(WRAP_CONTENT, LayoutParams.MATCH_PARENT).apply { rightMargin = dp(12) })
		if (focused != null) focusButton(focused.coerceAtMost(pills.size - 1))
	}

	fun focusButton(i: Int = 0) = buttons.getChildAt(i)?.requestFocus() ?: false

	override fun focus() = focusButton()

	override fun move(delta: Int): Boolean {
		val i = buttons.indexOfChild(buttons.focusedChild ?: return false)
		return buttons.getChildAt(i + delta)?.requestFocus() ?: false
	}

	fun bind(item: Item) {
		if (shown != item.id) {
			if (shown != null) { appear.snap(0f); appear.to(1f) }
			shown = item.id
			bindTitle(item)
		}
		val code = listOfNotNull(item.episodeCode, item.name).joinToString(" · ")
		episode.text = code
		episode.visibility = if (item.isEpisode) VISIBLE else GONE
		meta.text = buildList {
			if (item.type == "Series") add("Serie")
			if (item.genres.isNotEmpty()) add(item.genres.take(2).joinToString(", "))
			item.year?.let { add(it.toString()) }
			if (item.runtimeMs > 0 && item.type != "Series" && item.type != "BoxSet") add(formatRuntime(item.runtimeMs))
			item.rating?.let(::add)
			item.score?.takeIf { it > 0 }?.let { add("★ %.1f".format(it)) }
			addAll(item.badges)
		}.joinToString("  ·  ")
		meta.visibility = if (meta.text.isEmpty()) GONE else VISIBLE
		overview.text = item.overview.orEmpty().replace(Regex("<[^>]*>"), " ").trim()
		overview.visibility = if (overview.text.isEmpty()) GONE else VISIBLE
	}

	private fun bindTitle(item: Item) {
		logoRequest?.dispose()
		logo.setImageDrawable(null)
		logo.visibility = GONE
		title.text = item.seriesName ?: item.name
		title.visibility = VISIBLE
		val ref = item.logo ?: return
		title.visibility = INVISIBLE
		logoRequest = context.app.images.enqueue(
			ImageRequest.Builder(context).data(context.app.api.image(ref, dp(330), dp(96))).target(
				onSuccess = {
					logo.setImageDrawable(BitmapDrawable(resources, it.toBitmap()))
					logo.visibility = VISIBLE
					title.visibility = GONE
				},
				onError = { title.visibility = VISIBLE },
			).build()
		)
	}

	private class Dots(context: Context) : View(context) {
		var count = 0
		var current = 0
		private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
		override fun onDraw(canvas: Canvas) {
			val r = dp(3f)
			val step = dp(13f)
			var x = width / 2f - (count - 1) * step / 2
			for (i in 0 until count) {
				paint.color = if (i == current) TEXT else 0x59FFFFFF
				canvas.drawCircle(x, height / 2f, r, paint)
				x += step
			}
		}
	}
}
