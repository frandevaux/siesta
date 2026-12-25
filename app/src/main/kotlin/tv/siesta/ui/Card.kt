package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.BlurMaskFilter
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.View
import coil3.request.Disposable
import coil3.request.ImageRequest
import coil3.toBitmap
import tv.siesta.app
import tv.siesta.data.Item
import tv.siesta.data.RowStyle
import tv.siesta.data.twoLines

/** Medidas (px) y pinceles compartidos por todas las tarjetas de un estilo. */
class CardSpec private constructor(c: Context, val style: RowStyle) {
	val title = text(c, if (style == RowStyle.SEASON) 14f else 13f, Fonts.semibold, TEXT)
	/** Las temporadas son texto suelto, centrado en su lugar: se corren para que la primera quede alineada con lo demás. */
	val inset = c.dp(if (style == RowStyle.SEASON) 17 else 0)
	val imageW = c.dp(when (style) { RowStyle.LANDSCAPE -> 201; RowStyle.EPISODE -> 240; RowStyle.POSTER -> 127; RowStyle.PERSON -> 104; RowStyle.SEASON -> 0 }) +
		// El ancho de "Temporada 1" cambia con el idioma
		(if (style == RowStyle.SEASON) title.measureText(tr(R.string.season_n, 1)).toInt() + 2 * inset else 0)
	val imageH = c.dp(when (style) { RowStyle.LANDSCAPE -> 113; RowStyle.EPISODE -> 135; RowStyle.POSTER -> 190; RowStyle.PERSON -> 104; RowStyle.SEASON -> 36 })
	val gap = c.dp(when (style) { RowStyle.SEASON -> 0; else -> 20 })
	val height = imageH + c.dp(when (style) { RowStyle.LANDSCAPE -> 46; RowStyle.EPISODE -> 92; RowStyle.POSTER -> 30; RowStyle.PERSON -> 44; RowStyle.SEASON -> 0 })
	val step = imageW + gap
	/** Oscurece de a poco el tercio de abajo de la imagen. */
	val shade = Paint(Paint.ANTI_ALIAS_FLAG).apply {
		shader = LinearGradient(0f, imageH - c.dp(38f), 0f, imageH.toFloat(), intArrayOf(0, 0x40000000, 0xA6000000.toInt()), null, Shader.TileMode.CLAMP)
	}
	val radius = when (style) { RowStyle.PERSON, RowStyle.SEASON -> imageH / 2f; else -> c.dp(10f) }
	val growth = when (style) { RowStyle.POSTER -> .09f; RowStyle.SEASON -> .05f; else -> .08f }

	/** Texto negro sobre blanco, para lo enfocado. */
	val picked = TextPaint(title).apply { color = Color.BLACK }
	val sub = text(c, 12f, Fonts.regular, TEXT_2)
	val body = text(c, 11.5f, Fonts.regular, TEXT_3)

	/** Sombra dibujada una vez, a baja resolución, y compartida. */
	private val pad = c.dp(28)
	val shadow: Bitmap = Bitmap.createBitmap((imageW + 2 * pad) / 4, (imageH + 2 * pad) / 4, Bitmap.Config.ALPHA_8).also {
		val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK; maskFilter = BlurMaskFilter(pad / 9f, BlurMaskFilter.Blur.NORMAL) }
		val m = pad / 4f
		Canvas(it).drawRoundRect(m, m, it.width - m, it.height - m, radius / 4, radius / 4, p)
	}
	val shadowRect = RectF(-pad.toFloat(), -pad + c.dp(10f), imageW + pad.toFloat(), imageH + pad + c.dp(10f))

	private fun text(c: Context, size: Float, face: android.graphics.Typeface, color: Int) =
		TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = c.dp(size); typeface = face; this.color = color }

	companion object {
		private val all = HashMap<RowStyle, CardSpec>()
		fun of(c: Context, style: RowStyle) = all.getOrPut(style) { CardSpec(c, style) }
	}
}

/** Una tarjeta completa en una sola View: imagen, avance, visto y textos se dibujan en el mismo canvas. */
class Card(context: Context, private val spec: CardSpec, private val twoLines: Boolean = false) : View(context) {
	var item: Item? = null
		private set
	private var bitmap: Bitmap? = null
	private var request: Disposable? = null
	private var wanted = false
	private var line1: CharSequence = ""
	private var line2: CharSequence = ""
	private var body: StaticLayout? = null
	private var initials = ""
	private var focus = 0f

	private val image = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
	private val matrix = Matrix()
	private val rect = RectF(0f, 0f, spec.imageW.toFloat(), spec.imageH.toFloat())
	private val spring = Spring(0f, 18f, .004f) { focus = it; invalidate() }

	init {
		isFocusable = true
		isFocusableInTouchMode = true
		isLongClickable = true
	}

	override fun onMeasure(w: Int, h: Int) = setMeasuredDimension(spec.imageW, spec.height)
	override fun hasOverlappingRendering() = false

	fun bind(item: Item, load: Boolean) {
		release()
		this.item = item
		val w = spec.imageW.toFloat()
		fun cut(s: String, p: TextPaint) = TextUtils.ellipsize(s, p, w, TextUtils.TruncateAt.END)
		body = null
		line2 = ""
		when (spec.style) {
			RowStyle.LANDSCAPE -> {
				line1 = cut(item.seriesName ?: item.name, spec.title)
				line2 = cut(if (item.isEpisode) listOfNotNull(item.episodeCode, item.name).joinToString(" · ")
					else if (item.positionMs > 0) tr(R.string.time_left, formatRuntime(item.runtimeMs - item.positionMs)) else item.year?.toString().orEmpty(), spec.sub)
			}
			RowStyle.EPISODE -> {
				line1 = cut(if (item.episode != null) "${item.episode}. ${item.name}" else item.name, spec.title)
				item.overview?.let {
					body = StaticLayout.Builder.obtain(it, 0, it.length, spec.body, spec.imageW).setMaxLines(3)
						.setEllipsize(TextUtils.TruncateAt.END).setIncludePad(false).setLineSpacing(0f, 1.12f)
						.setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE).build()
				}
			}
			RowStyle.PERSON -> { line1 = cut(item.name, spec.title); line2 = cut(item.role.orEmpty(), spec.sub) }
			else -> if (twoLines && item.isVideo) twoLines(item.name).let { (a, b) -> line1 = cut(a, spec.title); line2 = cut(b, spec.sub) }
				else line1 = cut(item.label, spec.title)
		}
		initials = item.name.split(' ').filter { it.isNotEmpty() }.let { p -> listOfNotNull(p.firstOrNull(), p.drop(1).lastOrNull()) }.joinToString("") { it.take(1) }
		contentDescription = listOf(line1, line2).filter { it.isNotEmpty() }.joinToString(", ")
		if (load) loadImage()
		invalidate()
	}

	fun loadImage() {
		if (wanted || spec.style == RowStyle.SEASON) return
		val item = item ?: return
		wanted = true
		val ref = when (spec.style) {
			RowStyle.POSTER -> item.poster
			RowStyle.PERSON -> item.primary
			else -> item.landscape
		} ?: return
		request = context.app.images.enqueue(
			ImageRequest.Builder(context).data(context.app.api.image(ref, spec.imageW, spec.imageH))
				.target(onSuccess = { if (this.item === item) show(it.toBitmap()) }).build()
		)
	}

	private fun show(b: Bitmap) {
		bitmap = b
		val s = maxOf(spec.imageW.toFloat() / b.width, spec.imageH.toFloat() / b.height)
		matrix.setScale(s, s)
		matrix.postTranslate((spec.imageW - b.width * s) / 2, (spec.imageH - b.height * s) / 2)
		image.shader = BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(matrix) }
		invalidate()
	}

	fun release() {
		request?.dispose()
		request = null
		wanted = false
		bitmap = null
		image.shader = null
	}

	override fun onFocusChanged(gained: Boolean, direction: Int, previous: android.graphics.Rect?) {
		super.onFocusChanged(gained, direction, previous)
		spring.to(if (gained) 1f else 0f)
	}

	override fun onDraw(canvas: Canvas) {
		val item = item ?: return
		val w = rect.right
		val h = rect.bottom
		val scale = 1 + spec.growth * focus
		canvas.save()
		canvas.scale(scale, scale, w / 2, h / 2)
		if (spec.style == RowStyle.SEASON) drawChip(canvas) else {
			if (focus > .01f) {
				shadowPaint.alpha = (focus * 150).toInt().coerceIn(0, 255)
				canvas.drawBitmap(spec.shadow, null, spec.shadowRect, shadowPaint)
			}
			if (bitmap != null) canvas.drawRoundRect(rect, spec.radius, spec.radius, image) else {
				canvas.drawRoundRect(rect, spec.radius, spec.radius, placeholder)
				val text = if (spec.style == RowStyle.PERSON) initials else if (spec.style == RowStyle.POSTER) line1 else ""
				canvas.drawText(text, 0, text.length, (w - spec.sub.measureText(text, 0, text.length)) / 2, h / 2 + dp(4f), spec.sub)
			}
			if (item.progress > 0) drawProgress(canvas, item.progress)
			else if (item.played && spec.style != RowStyle.PERSON) drawCheck(canvas)
		}
		canvas.restore()

		// El texto baja lo que crece la imagen, sin escalarse
		val y = h + h * spec.growth / 2 * focus
		when (spec.style) {
			RowStyle.SEASON -> Unit
			RowStyle.POSTER -> if (item.isVideo) {
				drawCentered(canvas, line1, y + dp(18f), spec.title, 1f)
				drawCentered(canvas, line2, y + dp(34f), spec.sub, 1f)
			} else if (focus > .02f) drawCentered(canvas, line1, y + dp(18f), spec.title, focus)
			RowStyle.PERSON -> {
				drawCentered(canvas, line1, y + dp(18f), spec.title, 1f)
				drawCentered(canvas, line2, y + dp(34f), spec.sub, 1f)
			}
			else -> {
				canvas.drawText(line1, 0, line1.length, 0f, y + dp(20f), spec.title)
				if (line2.isNotEmpty()) canvas.drawText(line2, 0, line2.length, 0f, y + dp(37f), spec.sub)
				body?.let { canvas.save(); canvas.translate(0f, y + dp(28f)); it.draw(canvas); canvas.restore() }
			}
		}
	}

	private fun drawCentered(c: Canvas, s: CharSequence, y: Float, p: TextPaint, alpha: Float) {
		val old = p.alpha
		p.alpha = (old * alpha.coerceIn(0f, 1f)).toInt()
		c.drawText(s, 0, s.length, (rect.right - p.measureText(s, 0, s.length)) / 2, y, p)
		p.alpha = old
	}

	/** Como las pestañas de arriba: rayita en la actual, píldora blanca en la enfocada. */
	private fun drawChip(c: Canvas) {
		val w = spec.title.measureText(line1, 0, line1.length)
		val x = (rect.right - w) / 2
		val y = rect.bottom / 2
		fill.color = Color.WHITE
		if (isFocused) c.drawRoundRect(x - dp(15f), y - dp(15f), x + w + dp(15f), y + dp(15f), dp(15f), dp(15f), fill)
		else if (isActivated) c.drawRoundRect(rect.right / 2 - dp(7f), y + dp(10.5f), rect.right / 2 + dp(7f), y + dp(13f), dp(1.25f), dp(1.25f), fill)
		val p = if (isFocused) spec.picked else spec.title
		if (!isFocused) {
			p.color = if (isActivated) Color.WHITE else 0xB3F5F5F7.toInt()
			p.setShadowLayer(dp(4f), 0f, dp(.5f), 0x99000000.toInt())
		}
		c.drawText(line1, 0, line1.length, x, y + dp(5f), p)
	}

	private fun drawProgress(c: Canvas, progress: Float) {
		val m = dp(10f)
		val t = dp(4f)
		val y = rect.bottom - m
		// Un sombreado suave en vez de un borde, para que se lea sobre imágenes claras
		c.drawRoundRect(rect, spec.radius, spec.radius, spec.shade)
		fill.color = 0x59FFFFFF
		c.drawRoundRect(m, y - t, rect.right - m, y, t / 2, t / 2, fill)
		fill.color = Color.WHITE
		c.drawRoundRect(m, y - t, m + (rect.right - 2 * m) * progress.coerceAtLeast(.03f), y, t / 2, t / 2, fill)
	}

	private fun drawCheck(c: Canvas) {
		val r = dp(9f)
		val x = rect.right - dp(8f) - r
		val y = dp(8f) + r
		fill.color = 0xB3000000.toInt()
		c.drawCircle(x, y, r, fill)
		stroke.strokeWidth = dp(1.8f)
		c.drawLine(x - r * .38f, y + r * .02f, x - r * .1f, y + r * .32f, stroke)
		c.drawLine(x - r * .1f, y + r * .32f, x + r * .42f, y - r * .3f, stroke)
	}

	private companion object {
		val placeholder = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = PLACEHOLDER }
		val shadowPaint = Paint(Paint.FILTER_BITMAP_FLAG)
		val fill = Paint(Paint.ANTI_ALIAS_FLAG)
		val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; strokeCap = Paint.Cap.ROUND }
	}
}
