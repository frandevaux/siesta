package tv.siesta.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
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

fun formatRuntime(ms: Long): String {
	val min = (ms / 60_000).toInt().coerceAtLeast(1)
	return if (min >= 60) "${min / 60} h" + (if (min % 60 > 0) " ${min % 60} min" else "") else "$min min"
}
