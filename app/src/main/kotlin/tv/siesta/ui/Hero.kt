package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.content.Context
import android.widget.TextView
import android.text.style.ReplacementSpan
import android.text.Spanned
import android.text.SpannableString
import android.graphics.Path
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
import tv.siesta.app
import tv.siesta.data.Item

/** Bloque principal: logo o título, datos, sinopsis y botones, sobre el fondo. */
/** Con [onPick] es un carrusel: no lleva botones, se elige todo el bloque y el indicador muestra el foco. */
class Hero(context: Context, private val onPick: (() -> Unit)? = null) : LinearLayout(context), Header {
	override val view: View get() = this
	private val logo = ImageView(context).apply {
		adjustViewBounds = true
		maxWidth = dp(330)
		maxHeight = dp(96)
		scaleType = ImageView.ScaleType.FIT_START
	}
	private val title = context.label(42f, Fonts.display, lines = 2).apply { letterSpacing = -.02f; setLineSpacing(0f, .95f) }
	private val episode = context.label(18f, Fonts.semibold)
	private val meta = context.label(14f, Fonts.medium, READING).apply(::shade)
	private val overview = context.label(14.5f, Fonts.regular, READING, 3).apply { setLineSpacing(0f, 1.18f); shade(this) }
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
		setPadding(dp(RowView.SIDE), 0, dp(RowView.SIDE), dp(if (onPick != null) 20 else 26))
		fun add(v: View, top: Int, width: Int = WRAP_CONTENT, height: Int = WRAP_CONTENT) =
			addView(v, LayoutParams(width, height).apply { topMargin = dp(top) })
		add(logo, 0)
		add(title, 0, dp(560))
		add(episode, 12, dp(480))
		add(meta, 12)
		add(overview, 8, dp(470))
		add(buttons, 18, LayoutParams.MATCH_PARENT, dp(42))
		addView(dots, LayoutParams(LayoutParams.MATCH_PARENT, dp(6)).apply { topMargin = dp(18); bottomMargin = -dp(8) })
		dots.visibility = GONE
		onPick?.let { pick ->
			buttons.visibility = GONE
			dots.isFocusable = true
			dots.isFocusableInTouchMode = true
			dots.defaultFocusHighlightEnabled = false
			dots.setOnClickListener { pick() }
			dots.setOnFocusChangeListener { v, _ -> v.invalidate() }
		}
	}

	override fun hasOverlappingRendering() = false

	override fun fade(amount: Float) {
		dim = 1 - amount.coerceIn(0f, 1f)
		alpha = appear.value * dim
		val v = if (dim < .01f) INVISIBLE else VISIBLE
		if (visibility != v) visibility = v
	}

	fun setDots(count: Int, current: Int) {
		dots.visibility = if (count > 0) VISIBLE else GONE
		dots.count = count
		dots.current = current
		dots.invalidate()
	}

	fun setButtons(vararg pills: Pill) {
		val focused = (0 until buttons.childCount).firstOrNull { buttons.getChildAt(it).isFocused }
		buttons.removeAllViews()
		for (p in pills) buttons.addView(p, LayoutParams(if (p is IconPill) dp(42) else WRAP_CONTENT, LayoutParams.MATCH_PARENT).apply { rightMargin = dp(12) })
		if (focused != null) focusButton(focused.coerceAtMost(pills.size - 1))
	}

	fun focusButton(i: Int = 0) = buttons.getChildAt(i)?.requestFocus() ?: false

	override fun focus() = if (onPick != null) dots.requestFocus() else focusButton()

	override fun move(delta: Int): Boolean {
		val i = buttons.indexOfChild(buttons.focusedChild ?: return false)
		return buttons.getChildAt(i + delta)?.requestFocus() ?: false
	}

	fun bind(item: Item) {
		if (shown != item.id) {
			if (shown != null) { appear.snap(0f); appear.to(1f) }
			shown = item.id
			bindTitle(item)
			dots.contentDescription = item.name
		}
		val code = listOfNotNull(item.episodeCode, item.name).joinToString(" · ")
		episode.text = code
		episode.visibility = if (item.isEpisode) VISIBLE else GONE
		val facts = buildList {
			if (item.type == "Series") add(tr(R.string.show))
			if (item.genres.isNotEmpty()) add(item.genres.take(2).joinToString(", "))
			item.year?.let { add(it.toString()) }
			if (item.runtimeMs > 0 && item.type != "Series" && item.type != "BoxSet") add(formatRuntime(item.runtimeMs))
			item.rating?.let(::add)
			item.score?.takeIf { it > 0 }?.let { add("★ %.1f".format(it)) }
			item.critics?.let { add(tr(R.string.critics, TOMATO.toString(), it)) }
			addAll(item.badges)
		}.joinToString("  ·  ")
		meta.text = SpannableString(facts).apply {
			val at = facts.indexOf(TOMATO)
			if (at >= 0) setSpan(TomatoSpan(fresh = item.critics!! >= 60), at, at + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
		}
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

	/** Sobre una imagen clara el degradado no alcanza: una sombra suave separa el texto del fondo. */
	private fun shade(view: TextView) = view.setShadowLayer(dp(5f), 0f, dp(1f), 0xB3000000.toInt())

	private companion object { const val READING = 0xEBF5F5F7.toInt(); const val TOMATO = '\uFFFC' }

	/** Puntaje de la crítica: tomate rojo si gustó (60 % o más) y verde si no. Dibujo propio, no el logo de Rotten Tomatoes. */
	private class TomatoSpan(private val fresh: Boolean) : ReplacementSpan() {
		private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
		private val leaf = Path()
		override fun getSize(paint: Paint, text: CharSequence?, start: Int, end: Int, fm: Paint.FontMetricsInt?) = (paint.textSize * .95f).toInt()
		override fun draw(canvas: Canvas, text: CharSequence?, start: Int, end: Int, x: Float, top: Int, y: Int, bottom: Int, paint: Paint) {
			val s = paint.textSize * .9f
			val cx = x + s / 2
			val cy = y - s * .36f
			fill.color = if (fresh) 0xFFFA3C2D.toInt() else 0xFF8FA53A.toInt()
			canvas.drawOval(cx - s * .48f, cy - s * .4f, cx + s * .48f, cy + s * .44f, fill)
			fill.color = if (fresh) 0xFF3FA34D.toInt() else 0xFF5B6B2A.toInt()
			leaf.rewind()
			val ly = cy - s * .34f
			for (i in 0 until 10) {
				val a = Math.PI * i / 5 - Math.PI / 2
				val r = s * if (i % 2 == 0) .32f else .11f
				val px = cx + (kotlin.math.cos(a) * r).toFloat()
				val py = ly + (kotlin.math.sin(a) * r * .6f).toFloat()
				if (i == 0) leaf.moveTo(px, py) else leaf.lineTo(px, py)
			}
			leaf.close()
			canvas.drawPath(leaf, fill)
		}
	}

	private class Dots(context: Context) : View(context) {
		var count = 0
		var current = 0
		private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
		override fun onDraw(canvas: Canvas) {
			if (count < 2) return
			val d = dp(6f)
			val gap = dp(7f)
			// El actual es una barra; se apaga cuando el foco está en otro lado
			val wide = if (isFocused) dp(26f) else d
			// Con muchos se ve un tramo de siete; el del borde, más chico, avisa que hay más
			val n = minOf(count, 7)
			val first = (current - n / 2).coerceIn(0, count - n)
			var x = (width - (n - 1) * (d + gap) - wide) / 2
			for (i in first until first + n) {
				paint.color = if (i != current) 0x59FFFFFF else if (isFocused) TEXT else 0xB3FFFFFF.toInt()
				val w = if (i == current) wide else d
				val more = i != current && (i == first && first > 0 || i == first + n - 1 && i < count - 1)
				val inset = if (more) dp(1.5f) else 0f
				canvas.drawRoundRect(x + inset, inset, x + w - inset, d - inset, d / 2, d / 2, paint)
				x += w + gap
			}
		}
	}
}
