package tv.siesta.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView

enum class Tab { HOME, MOVIES, SHOWS, VIDEOS, COLLECTIONS, SEARCH, SETTINGS }

/** Pestañas sueltas sobre el fondo, que ya viene sombreado ahí. Al pasar por una se abre, sin tener que apretar OK. */
class Nav(context: Context, private val onSelect: (Tab) -> Unit, private val onEnter: () -> Unit) : LinearLayout(context) {
	var selected = 0
		private set
	private val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
	private var tabs = emptyList<Tab>()
	private val pick = Runnable { onSelect(tabs[selected]) }

	init {
		// Android enfoca lo primero que encuentra: sin esto la app arrancaría en las pestañas y no en el contenido
		descendantFocusability = FOCUS_BLOCK_DESCENDANTS
		setPadding(dp(4), dp(4), dp(4), dp(4))
		setWillNotDraw(false)
	}

	/** Cambia solo lo que haga falta: la pestaña enfocada sigue siendo la misma, aunque aparezca otra antes. */
	fun setTabs(names: Map<Tab, String>) {
		val now = tabs.getOrNull(selected)
		for (i in tabs.indices.reversed()) if (tabs[i] !in names) removeViewAt(i)
		val kept = tabs.filter { it in names }
		names.entries.forEachIndexed { i, (tab, name) ->
			if (tab !in kept) addView(tab(), i, LayoutParams(LayoutParams.WRAP_CONTENT, dp(30)))
			(getChildAt(i) as TextView).text = name
		}
		tabs = names.keys.toList()
		selected = tabs.indexOf(now).coerceAtLeast(0)
		paint()
		if (now != null && now !in names) onSelect(tabs[0])
	}

	private fun tab() = context.label(14f, Fonts.semibold).apply {
		gravity = Gravity.CENTER
		maxWidth = dp(180) // el nombre de una biblioteca puede ser cualquiera
		setPadding(dp(18), 0, dp(18), 0)
		background = GradientDrawable().apply { cornerRadius = 999f }
		isFocusable = true
		isFocusableInTouchMode = true
		setOnFocusChangeListener { _, _ -> paint() }
		setOnClickListener { v -> indexOfChild(v).let { if (selected != it) select(it) }; flush(); onEnter() }
	}

	override fun hasOverlappingRendering() = false

	override fun onDraw(canvas: Canvas) {
		val tab = getChildAt(selected) ?: return
		if (tab.isFocused) return
		val x = (tab.left + tab.right) / 2f
		val y = tab.bottom - dp(2f)
		canvas.drawRoundRect(x - dp(7f), y - dp(2.5f), x + dp(7f), y, dp(1.25f), dp(1.25f), mark)
	}

	private fun paint() {
		for (i in 0 until childCount) with(getChildAt(i) as TextView) {
			(background as GradientDrawable).setColor(if (isFocused) Color.WHITE else 0)
			setTextColor(if (isFocused) Color.BLACK else if (i == selected) Color.WHITE else 0xCCF5F5F7.toInt())
			if (isFocused) setShadowLayer(0f, 0f, 0f, 0) else setShadowLayer(dp(4f), 0f, dp(.5f), 0x99000000.toInt())
		}
		invalidate()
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
	fun flush() { if (handler?.hasCallbacks(pick) == true) { removeCallbacks(pick); pick.run() } }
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
