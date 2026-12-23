package tv.siesta.ui

import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.plus
import tv.siesta.data.ImageRef
import tv.siesta.data.Item
import tv.siesta.data.Row
import tv.siesta.data.RowStyle

/** Bloque de arriba de una pantalla con filas. */
interface Header {
	val view: View
	/** Se apaga a medida que suben las filas. */
	fun fade(amount: Float)
	fun focus(): Boolean
	/** Mueve el foco a los costados; false en el borde. */
	fun move(delta: Int): Boolean
}

/** Lo que la actividad necesita de cada pantalla. */
interface Screen {
	val view: View
	fun enter(animate: Boolean, focus: Boolean = true)
	fun leave()
	fun destroy()
	fun refresh()
	fun onKey(code: Int): Boolean
	/** Baja el foco de las pestañas al contenido; false si todavía no hay nada. */
	fun focusContent(): Boolean
	fun toTop(): Boolean
}

/**
 * Pantalla = bloque principal + filas. El desplazamiento vertical mueve las filas con translationY,
 * sin volver a medir ni a ubicar nada.
 */
abstract class Page(protected val host: MainActivity) : ViewGroup(host), Screen {
	override val view: View get() = this
	protected val scope: CoroutineScope = host.scope + SupervisorJob(host.scope.coroutineContext[Job])
	protected abstract val header: Header
	protected val rows = ArrayList<RowView>()
	private val pools = HashMap<RowStyle, RecyclerView.RecycledViewPool>()
	private val tops = ArrayList<Int>()
	protected open val headerHeight = dp(360)
	private val rowGap = dp(18)
	private var section = -1
	protected val atTop get() = section < 0
	private var current = false
	private var backdrop: ImageRef? = null
	private val scroll = Spring(0f, 11f) { applyScroll(it) }
	private val appear = Spring(1f, 14f, .01f) { alpha = it }

	init {
		clipChildren = false
	}

	override fun hasOverlappingRendering() = false

	override fun onMeasure(w: Int, h: Int) {
		val width = MeasureSpec.getSize(w)
		header.view.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(headerHeight, MeasureSpec.EXACTLY))
		for (r in rows) r.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), 0)
		setMeasuredDimension(width, MeasureSpec.getSize(h))
	}

	override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
		header.view.layout(0, 0, r - l, headerHeight)
		tops.clear()
		var y = headerHeight
		for (row in rows) {
			row.layout(0, y, r - l, y + row.measuredHeight)
			tops.add(y)
			y += row.measuredHeight + rowGap
		}
		applyScroll(scroll.value)
	}

	private fun applyScroll(v: Float) {
		val y = -v.toInt().toFloat()
		header.view.translationY = y
		header.fade(v / dp(190f))
		if (current) host.scrolled(this, v)
		val goal = scroll.target
		for ((i, row) in rows.withIndex()) {
			row.translationY = y
			val top = tops.getOrNull(i) ?: continue
			val bottom = top + row.measuredHeight
			fun inside(s: Float) = bottom - s > -dp(20) && top - s < height + dp(20)
			val vis = if (inside(v) || inside(goal)) VISIBLE else INVISIBLE
			if (row.visibility != vis) row.visibility = vis
			// Lo que queda asomado arriba se desvanece en vez de verse cortado
			// y abajo no se muestra hasta que entren el título y algo de las imágenes
			val under = ((height - (top - v) - dp(44)) / dp(24)).coerceIn(0f, 1f)
			row.fade(((bottom - v - dp(24)) / dp(60)).coerceIn(0f, 1f) * under, ((top - v) / dp(24)).coerceIn(0f, 1f))
		}
	}

	private fun targetFor(s: Int): Float {
		if (s < 0 || s >= tops.size) return 0f
		val max = tops.last() + rows.last().measuredHeight + dp(28) - height
		// Las temporadas quedan a la vista mientras se recorren los episodios
		val top = if (s > 0 && rows[s - 1].row.style == RowStyle.SEASON) tops[s - 1] else tops[s]
		return (top - dp(52)).coerceIn(0, max.coerceAtLeast(0)).toFloat()
	}

	private fun go(s: Int) {
		section = s
		scroll.to(targetFor(s))
		applyScroll(scroll.value)
		updateLoading()
		host.backdrop.blur(s >= 0)
		if (s < 0) header.focus() else rows[s].focusSelected()
	}

	private fun updateLoading() {
		for ((i, row) in rows.withIndex()) row.setLoading(current && i in section - 1..section + 2)
	}

	protected fun setBackdrop(ref: ImageRef?) {
		backdrop = ref
		if (current) host.backdrop.show(ref, section >= 0)
	}

	protected fun setRows(next: List<Row>) {
		// Mismas filas con otros datos: se actualizan en el lugar y no se pierde la posición
		if (rows.map { it.row.title to it.row.style } == next.map { it.title to it.style }) {
			rows.zip(next).forEach { (view, row) -> view.update(row) }
			return
		}
		val hadFocus = section >= 0
		rows.forEach(::removeView)
		rows.clear()
		for (r in next) rows.add(RowView(host, pools, r, ::onItem, ::onItemLong).also { addView(it); onRow(it) })
		updateLoading()
		if (hadFocus) {
			section = -1
			scroll.snap(0f)
			// Oculta no puede pedir el foco: se lo sacaría a la pantalla de adelante
			if (current) go(-1)
		}
	}

	protected open fun onRow(view: RowView) = Unit
	protected open fun onItem(row: Row, item: Item) = host.open(item)
	protected open fun onItemLong(row: Row, item: Item) = host.open(item)
	/** Izquierda o derecha más allá de los botones. */
	protected open fun onHeroEdge(delta: Int) = Unit
	override fun refresh() = Unit

	override fun enter(animate: Boolean, focus: Boolean) {
		current = true
		visibility = VISIBLE
		if (animate) { appear.snap(0f); appear.to(1f) }
		host.backdrop.show(backdrop, section >= 0)
		updateLoading()
		host.scrolled(this, scroll.value)
		if (focus) focusContent()
	}

	override fun focusContent() = if (section < 0) header.focus() else rows[section].focusSelected()

	override fun leave() {
		current = false
		visibility = GONE
		updateLoading()
	}

	override fun destroy() = scope.cancel()

	override fun onKey(code: Int): Boolean {
		when (code) {
			KeyEvent.KEYCODE_DPAD_DOWN -> if (section < rows.size - 1) go(section + 1)
			KeyEvent.KEYCODE_DPAD_UP -> if (section >= 0) go(section - 1) else host.focusNav()
			KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
				val d = if (code == KeyEvent.KEYCODE_DPAD_LEFT) -1 else 1
				if (section >= 0) rows[section].move(d) else if (!header.move(d)) onHeroEdge(d)
			}
			else -> return false
		}
		return true
	}

	/** Atrás vuelve primero al comienzo, como en tvOS. */
	override fun toTop(): Boolean = (section >= 0).also { if (it) go(-1) }
}
