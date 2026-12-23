package tv.siesta.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.graphics.ColorUtils

/** Pestañas en píldora de vidrio esmerilado. Al pasar por una se abre, sin tener que apretar OK. */
class Nav(context: Context, names: List<String>, private val onSelect: (Int) -> Unit, private val onEnter: () -> Unit, private val backdrop: Backdrop) : LinearLayout(context) {
	var selected = 0
		private set
	private val tint = Paint(Paint.ANTI_ALIAS_FLAG)
	private val box = RectF()
	private val pick = Runnable { onSelect(selected) }

	init {
		// Android enfoca lo primero que encuentra: sin esto la app arrancaría en las pestañas y no en "Reproducir"
		descendantFocusability = FOCUS_BLOCK_DESCENDANTS
		setPadding(dp(4), dp(4), dp(4), dp(4))
		setWillNotDraw(false)
		for ((i, name) in names.withIndex()) addView(context.label(14f, Fonts.semibold).apply {
			text = name
			gravity = Gravity.CENTER
			setPadding(dp(18), 0, dp(18), 0)
			background = GradientDrawable().apply { cornerRadius = 999f }
			isFocusable = true
			isFocusableInTouchMode = true
			setOnFocusChangeListener { _, _ -> paint() }
			setOnClickListener { if (selected != i) select(i); flush(); onEnter() }
		}, LayoutParams(LayoutParams.WRAP_CONTENT, dp(30)))
		paint()
	}

	override fun hasOverlappingRendering() = false
	override fun onAttachedToWindow() { super.onAttachedToWindow(); backdrop.overlays.add(this) }
	override fun onDetachedFromWindow() { backdrop.overlays.remove(this); super.onDetachedFromWindow() }

	override fun onDraw(canvas: Canvas) {
		box.set(0f, 0f, width.toFloat(), height.toFloat())
		backdrop.drawGlass(canvas, this, box, height / 2f)
		// Sobre la imagen nítida oscurece, porque puede ser un cielo blanco; sobre un fondo ya oscuro aclara, como los botones
		tint.color = ColorUtils.blendARGB(Pill.VEIL, 0x992C2C2E.toInt(), backdrop.sharpness)
		canvas.drawRoundRect(box, height / 2f, height / 2f, tint)
	}

	private fun paint() {
		for (i in 0 until childCount) with(getChildAt(i) as TextView) {
			(background as GradientDrawable).setColor(if (isFocused) Color.WHITE else if (i == selected) 0x33FFFFFF else 0)
			setTextColor(if (isFocused) Color.BLACK else if (i == selected) TEXT else 0xD9F5F5F7.toInt())
		}
	}

	private fun select(i: Int) {
		selected = i
		descendantFocusability = FOCUS_AFTER_DESCENDANTS
		getChildAt(i).requestFocus()
		paint()
		// Pasar rápido por varias no carga las del medio
		removeCallbacks(pick)
		postDelayed(pick, 180)
	}

	/** Abre ya mismo la pestaña elegida, si estaba esperando. */
	fun flush() { if (handler?.hasCallbacks(pick) == true) { removeCallbacks(pick); onSelect(selected) } }
	fun focusTab(): Boolean {
		descendantFocusability = FOCUS_AFTER_DESCENDANTS
		return getChildAt(selected).requestFocus()
	}
	fun move(d: Int) { if (selected + d in 0 until childCount) select(selected + d) }
	fun reset() { removeCallbacks(pick); selected = 0; descendantFocusability = FOCUS_BLOCK_DESCENDANTS; paint() }
	fun home() { select(0); flush() }

	fun fade(amount: Float) {
		alpha = 1 - amount.coerceIn(0f, 1f)
		val v = if (alpha < .01f) INVISIBLE else VISIBLE
		if (visibility != v) visibility = v
	}
}
