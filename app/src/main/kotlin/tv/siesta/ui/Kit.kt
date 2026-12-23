package tv.siesta.ui

import tv.siesta.data.tr
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import androidx.core.graphics.PathParser
import android.graphics.RectF
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Choreographer
import android.view.Gravity
import android.view.View
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import tv.siesta.R
import kotlin.math.abs
import kotlin.math.exp

const val TEXT = 0xFFF5F5F7.toInt()
const val TEXT_2 = 0xB3F5F5F7.toInt()
const val TEXT_3 = 0x80F5F5F7.toInt()
const val PLACEHOLDER = 0xFF1C1C1E.toInt()

private var density = 0f
fun Context.dp(v: Float): Float { if (density == 0f) density = resources.displayMetrics.density; return v * density }
fun Context.dp(v: Int): Int = (dp(v.toFloat()) + .5f).toInt()
fun View.dp(v: Int) = context.dp(v)
fun View.dp(v: Float) = context.dp(v)

object Fonts {
	lateinit var regular: Typeface
	lateinit var medium: Typeface
	lateinit var semibold: Typeface
	lateinit var display: Typeface
	fun init(c: Context) {
		if (::regular.isInitialized) return
		regular = ResourcesCompat.getFont(c, R.font.inter_regular)!!
		medium = ResourcesCompat.getFont(c, R.font.inter_medium)!!
		semibold = ResourcesCompat.getFont(c, R.font.inter_semibold)!!
		display = ResourcesCompat.getFont(c, R.font.inter_display_bold)!!
	}
}

fun Context.label(size: Float, face: Typeface, color: Int = TEXT, lines: Int = 1) = TextView(this).apply {
	setTextSize(TypedValue.COMPLEX_UNIT_DIP, size)
	typeface = face
	setTextColor(color)
	maxLines = lines
	ellipsize = android.text.TextUtils.TruncateAt.END
	includeFontPadding = false
}

/**
 * Resorte con amortiguación crítica: se puede redirigir en cualquier momento sin perder la velocidad,
 * que es lo que evita los tirones al mantener apretada una flecha.
 */
class Spring(var value: Float = 0f, private val speed: Float = 14f, private val epsilon: Float = .5f, private val onChange: (Float) -> Unit) :
	Choreographer.FrameCallback {
	private var velocity = 0f
	private var last = 0L
	private var running = false
	var onRest: (() -> Unit)? = null
	var target = value
		private set

	fun to(t: Float) {
		if (t == target && (running || value == t)) return
		target = t
		if (!running) {
			running = true
			last = 0L
			Choreographer.getInstance().postFrameCallback(this)
		}
	}

	fun snap(v: Float) {
		if (running) Choreographer.getInstance().removeFrameCallback(this)
		running = false
		velocity = 0f
		value = v
		target = v
		onChange(v)
	}

	override fun doFrame(now: Long) {
		if (!running) return
		val dt = if (last == 0L) 1 / 60f else ((now - last) / 1e9f).coerceIn(.001f, .034f)
		last = now
		val x = value - target
		val b = velocity + speed * x
		val e = exp(-speed * dt)
		value = target + (x + b * dt) * e
		velocity = (velocity - speed * b * dt) * e
		if (abs(value - target) < epsilon && abs(velocity) < epsilon * 20) {
			value = target
			velocity = 0f
			running = false
		} else Choreographer.getInstance().postFrameCallback(this)
		onChange(value)
		if (!running) onRest?.invoke()
	}
}

/** Botón en píldora: vidrio esmerilado en reposo, blanco y apenas más grande con foco. */
open class Pill(context: Context, text: String, private val action: (Pill) -> Unit) : TextView(context) {
	private val backdrop = (context as? MainActivity)?.backdrop
	private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
	private val box = RectF()
	private val grow = Spring(0f, 20f, .004f) { v -> scaleX = 1 + .06f * v; scaleY = scaleX }

	init {
		this.text = text
		setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15f)
		typeface = Fonts.semibold
		includeFontPadding = false
		gravity = Gravity.CENTER
		setTextColor(TEXT)
		minWidth = dp(44)
		setPadding(dp(22), 0, dp(22), 0)
		isFocusable = true
		isFocusableInTouchMode = true
		// El de Android pintaría un recuadro propio sobre el foco
		defaultFocusHighlightEnabled = false
		setOnClickListener { action(this) }
	}

	override fun onAttachedToWindow() { super.onAttachedToWindow(); backdrop?.overlays?.add(this) }
	override fun onDetachedFromWindow() { backdrop?.overlays?.remove(this); super.onDetachedFromWindow() }

	override fun onDraw(canvas: Canvas) {
		box.set(0f, 0f, width.toFloat(), height.toFloat())
		val r = height / 2f
		if (isFocused) paint.color = Color.WHITE else if (backdrop != null) {
			backdrop.drawGlass(canvas, this, box, r)
			paint.color = VEIL
		} else paint.color = OVER_VIDEO
		canvas.drawRoundRect(box, r, r, paint)
		super.onDraw(canvas)
	}

	override fun onFocusChanged(focused: Boolean, direction: Int, previous: android.graphics.Rect?) {
		super.onFocusChanged(focused, direction, previous)
		setTextColor(if (focused) Color.BLACK else TEXT)
		grow.to(if (focused) 1f else 0f)
		invalidate()
	}

	companion object {
		const val VEIL = 0x2EFFFFFF
		/** El video no se puede desenfocar: va en otra capa, por debajo de la app. */
		private const val OVER_VIDEO = 0xB35A5A5E.toInt()
	}
}

/** Redondo, con tres puntos. */
class DotsPill(context: Context, label: String, action: () -> Unit) : Pill(context, "", { action() }) {
	private val dot = Paint(Paint.ANTI_ALIAS_FLAG)

	init { contentDescription = label; setPadding(0, 0, 0, 0) }

	override fun onDraw(canvas: Canvas) {
		super.onDraw(canvas)
		dot.color = currentTextColor
		for (i in -1..1) canvas.drawCircle(width / 2f + i * dp(6.5f), height / 2f, dp(2f), dot)
	}
}

/** Trazos en una grilla de 24. */
enum class Icon(data: String) {
	MIX("M3,7 H6.5 C11,7 13,17 17.5,17 H21 M3,17 H6.5 C8.1,17 9.3,15.8 10.4,14.1 M13.6,9.9 C14.7,8.2 15.900,7 17.500,7 H21 M18,4 L21,7 L18,10 M18,14 L21,17 L18,20"),
	SEEN("M5,12.5 L10,17.5 L19.500,7"),
	HEART("M12,20 C5,15.5 3,12 3,8.8 A4.8,4.8 0 0 1 12,6.5 A4.8,4.8 0 0 1 21,8.8 C21,12 19,15.5 12,20 Z"),
	RESTART("M4,12 A8,8 0 1 0 6.600,6.100 L4,8.500 M4,4 V8.500 H8.500"),
	SERIES("M3,8 H21 V20 H3 Z M8,3.500 L12,8 L16,3.500");

	val path: Path = PathParser.createPathFromPathData(data)
}

/** Redondo, con un ícono: el nombre aparece debajo solo con el foco. [on] lo muestra relleno. */
class IconPill(context: Context, private val icon: Icon, private val label: String, private val on: Boolean = false, action: () -> Unit) : Pill(context, "", { action() }) {
	private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeWidth = 2.2f; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
	private val name = Paint(Paint.ANTI_ALIAS_FLAG).apply {
		textSize = dp(11.5f); typeface = Fonts.semibold; color = TEXT; textAlign = Paint.Align.CENTER
		setShadowLayer(dp(4f), 0f, dp(.5f), 0x99000000.toInt())
	}

	init { contentDescription = label; setPadding(0, 0, 0, 0) }

	override fun onDraw(canvas: Canvas) {
		super.onDraw(canvas)
		val back = if (isFocused) Color.WHITE else 0xFF2C2C2E.toInt()
		val s = dp(19f) / 24
		canvas.save()
		canvas.translate(width / 2f - 12 * s, height / 2f - 12 * s)
		canvas.scale(s, s)
		pen.color = currentTextColor
		if (on && icon == Icon.SEEN) {
			// Tilde calada en un disco
			pen.style = Paint.Style.FILL
			canvas.drawCircle(12f, 12f, 12f, pen)
			pen.color = back
			canvas.scale(.72f, .72f, 12f, 12f)
		}
		pen.style = if (on && icon == Icon.HEART) Paint.Style.FILL_AND_STROKE else Paint.Style.STROKE
		canvas.drawPath(icon.path, pen)
		canvas.restore()
		if (isFocused) canvas.drawText(label, width / 2f, height + dp(15f), name)
	}
}

fun formatRuntime(ms: Long): String {
	val min = (ms / 60_000).toInt().coerceAtLeast(1)
	return when {
		min < 60 -> tr(R.string.minutes, min)
		min % 60 == 0 -> tr(R.string.hours, min / 60)
		else -> tr(R.string.hours_minutes, min / 60, min % 60)
	}
}
