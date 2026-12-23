package tv.butaca.ui

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Choreographer
import android.view.Gravity
import android.view.View
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import tv.butaca.R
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

/** Botón en píldora: translúcido en reposo, blanco y apenas más grande con foco. */
class Pill(context: Context, text: String, private val action: (Pill) -> Unit) : TextView(context) {
	private val bg = GradientDrawable().apply { cornerRadius = 999f; setColor(IDLE) }
	private val grow = Spring(0f, 20f, .004f) { v -> scaleX = 1 + .06f * v; scaleY = scaleX }

	init {
		this.text = text
		setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15f)
		typeface = Fonts.semibold
		includeFontPadding = false
		gravity = Gravity.CENTER
		setTextColor(TEXT)
		background = bg
		minWidth = dp(44)
		setPadding(dp(22), 0, dp(22), 0)
		isFocusable = true
		isFocusableInTouchMode = true
		setOnClickListener { action(this) }
	}

	override fun onFocusChanged(focused: Boolean, direction: Int, previous: android.graphics.Rect?) {
		super.onFocusChanged(focused, direction, previous)
		bg.setColor(if (focused) Color.WHITE else IDLE)
		setTextColor(if (focused) Color.BLACK else TEXT)
		grow.to(if (focused) 1f else 0f)
	}

	private companion object { const val IDLE = 0x33FFFFFF }
}

fun formatRuntime(ms: Long): String {
	val min = (ms / 60_000).toInt().coerceAtLeast(1)
	return if (min >= 60) "${min / 60} h" + (if (min % 60 > 0) " ${min % 60} min" else "") else "$min min"
}
