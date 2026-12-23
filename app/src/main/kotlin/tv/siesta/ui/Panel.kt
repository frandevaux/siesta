package tv.siesta.ui

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** [plain] es para menús, donde no hay nada que tildar. */
class Option(val label: String, val selected: Boolean = false, val plain: Boolean = false, val focused: Boolean = selected, val action: () -> Unit)

/** Lista de opciones flotante, usada en el reproductor, los filtros y los ajustes. */
class Panel(context: Context, title: String, options: List<Option>, close: () -> Unit) : LinearLayout(context) {
	private val list = LinearLayout(context).apply { orientation = VERTICAL }

	init {
		orientation = VERTICAL
		background = GradientDrawable().apply { cornerRadius = dp(18f); setColor(0xFA2C2C2E.toInt()) }
		setPadding(dp(12), dp(18), dp(12), dp(12))
		addView(context.label(17f, Fonts.semibold).apply { text = title }, LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { leftMargin = dp(14); bottomMargin = dp(10) })
		for (o in options) list.addView(row(context, o, close), LayoutParams(MATCH_PARENT, dp(40)))
		addView(ScrollView(context).apply { isVerticalScrollBarEnabled = false; isFocusable = false; addView(list) }, LayoutParams(MATCH_PARENT, WRAP_CONTENT))
		post { list.getChildAt(options.indexOfFirst { it.focused }.coerceAtLeast(0))?.requestFocus() }
	}

	fun move(d: Int) { list.getChildAt(list.indexOfChild(list.focusedChild ?: return) + d)?.requestFocus() }

	private fun row(context: Context, o: Option, close: () -> Unit): TextView = context.label(15f, Fonts.medium).apply {
		text = (if (o.selected) "✓  " else if (o.plain) "" else "     ") + o.label
		gravity = Gravity.CENTER_VERTICAL
		setPadding(dp(14), 0, dp(14), 0)
		isFocusable = true
		isFocusableInTouchMode = true
		val bg = GradientDrawable().apply { cornerRadius = dp(10f); setColor(0) }
		background = bg
		setOnFocusChangeListener { _, f -> bg.setColor(if (f) Color.WHITE else 0); setTextColor(if (f) Color.BLACK else TEXT) }
		setOnClickListener { close(); o.action() }
	}
}
