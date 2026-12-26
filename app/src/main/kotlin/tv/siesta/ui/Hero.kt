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
import android.graphics.Color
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

	/** [delta]: cuánto se movió desde el anterior. */
	fun setDots(count: Int, current: Int, delta: Int = 0) {
		dots.visibility = if (count > 0) VISIBLE else GONE
		dots.show(count, current, delta)
	}

	/** Cuánto falta para que pase solo, de 0 a 1. */
	fun setProgress(amount: Float) { dots.progress = amount }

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

	/**
	 * Indicador del carrusel. El carrusel no tiene fin, así que los puntos son siempre los mismos y el actual los
	 * recorre dando la vuelta: con uno fijo en el centro parecía que no se movía. La barra se llena hasta que pasa solo.
	 */
	private class Dots(context: Context) : View(context) {
		private var count = 0
		private var at = 0
		/** Cuánto tiene de "actual" cada punto; siempre suman uno. */
		private val on = FloatArray(MOST)
		private val from = FloatArray(MOST)
		private val slide = Spring(1f, 13f, .004f) { v ->
			for (i in on.indices) on[i] = from[i] + ((if (i == at) 1f else 0f) - from[i]) * v
			invalidate()
		}
		var progress = 0f
			set(v) {
				val moved = (v * BAR).toInt() != (field * BAR).toInt()
				field = v
				if (moved && isFocused) invalidate()
			}
		private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
		private val clip = Path()

		fun show(total: Int, current: Int, delta: Int) {
			val first = count == 0
			count = minOf(total, MOST)
			if (count == 0) return
			val next = if (total <= MOST || (delta == 0 && current == 0)) current else (at + delta).mod(count)
			if (next == at && !first) return invalidate()
			at = next
			on.copyInto(from)
			if (first) slide.snap(1f) else { slide.snap(0f); slide.to(1f) }
		}

		override fun onDraw(canvas: Canvas) {
			if (count < 2) return
			val d = dp(6f)
			val gap = dp(7f)
			// El actual es una barra; se apaga cuando el foco está en otro lado
			val extra = if (isFocused) dp(BAR) - d else 0f
			var x = (width - (count - 1) * (d + gap) - d - extra) / 2
			for (i in 0 until count) {
				val w = d + extra * on[i]
				paint.color = Color.argb((0x59 + ((if (isFocused) 0x80 else 0xD9) - 0x59) * on[i]).toInt(), 255, 255, 255)
				canvas.drawRoundRect(x, 0f, x + w, d, d / 2, d / 2, paint)
				if (i == at && isFocused) {
					clip.rewind()
					clip.addRoundRect(x, 0f, x + w, d, d / 2, d / 2, Path.Direction.CW)
					canvas.save()
					canvas.clipPath(clip)
					paint.color = TEXT
					canvas.drawRoundRect(x, 0f, x + maxOf(d, w * progress), d, d / 2, d / 2, paint)
					canvas.restore()
				}
				x += w + gap
			}
		}

		private companion object { const val MOST = 6; const val BAR = 26f }
	}
}
