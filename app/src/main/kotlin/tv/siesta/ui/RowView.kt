package tv.siesta.ui

import android.content.Context
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import tv.siesta.data.Item
import tv.siesta.data.Row
import tv.siesta.data.RowStyle

/** Título + tira horizontal. El desplazamiento lo maneja un resorte propio y no el de RecyclerView. */
class RowView(
	context: Context,
	pools: MutableMap<RowStyle, RecyclerView.RecycledViewPool>,
	var row: Row,
	private val onClick: (Row, Item) -> Unit,
	private val onLongClick: (Row, Item) -> Unit,
) : ViewGroup(context) {
	private val spec = CardSpec.of(context, row.style)
	private val titleView: TextView? = if (row.title.isEmpty()) null else context.label(17f, Fonts.semibold).apply { text = row.title }
	private val titleH = if (titleView != null) dp(TITLE) else 0
	private val side = dp(SIDE) - spec.inset
	private var offset = 0
	private var loading = false
	var selected = row.start.coerceIn(0, (row.items.size - 1).coerceAtLeast(0))
		private set
	var onSelect: ((Int) -> Unit)? = null

	private val manager = object : LinearLayoutManager(context, HORIZONTAL, false) {
		override fun onRequestChildFocus(parent: RecyclerView, state: RecyclerView.State, child: View, focused: View?) = true
		override fun requestChildRectangleOnScreen(parent: RecyclerView, child: View, rect: Rect, immediate: Boolean, focusedChildVisible: Boolean) = false
		override fun calculateExtraLayoutSpace(state: RecyclerView.State, extra: IntArray) { extra[0] = spec.step; extra[1] = spec.step * 2 }
		override fun onInterceptFocusSearch(focused: View, direction: Int) = focused
	}
	private val list = RecyclerView(context).apply {
		layoutManager = manager
		itemAnimator = null
		clipChildren = false
		clipToPadding = false
		overScrollMode = OVER_SCROLL_NEVER
		setHasFixedSize(true)
		isFocusable = false
		descendantFocusability = FOCUS_AFTER_DESCENDANTS
		setPadding(side, 0, side, 0)
		setRecycledViewPool(pools.getOrPut(row.style) { RecyclerView.RecycledViewPool().apply { setMaxRecycledViews(0, 14) } })
	}
	private val scroll = Spring(0f, 13f) { v ->
		val d = v.toInt() - offset
		if (d != 0) { offset += d; list.scrollBy(d, 0) }
	}

	private inner class Holder(val card: Card) : RecyclerView.ViewHolder(card)
	private val adapter = object : RecyclerView.Adapter<Holder>() {
		init { setHasStableIds(true) }
		override fun getItemCount() = row.items.size
		override fun getItemId(position: Int) = row.items[position].stableId
		override fun onCreateViewHolder(parent: ViewGroup, type: Int) = Holder(Card(context, spec).apply {
			layoutParams = RecyclerView.LayoutParams(spec.imageW, spec.height).apply { rightMargin = spec.gap }
		})
		override fun onBindViewHolder(h: Holder, position: Int) {
			h.card.isActivated = position == active
			h.card.setOnClickListener { v -> (v as Card).item?.let { onClick(row, it) } }
			h.card.setOnLongClickListener { v -> (v as Card).item?.let { onLongClick(row, it) }; true }
			h.card.bind(row.items[position], loading)
		}
		override fun onViewRecycled(h: Holder) = h.card.release()
	}

	/** Elemento marcado sin foco (la temporada actual). */
	var active = -1
		set(v) { if (field != v) { field = v; eachCard { it.isActivated = manager.getPosition(it) == v; it.invalidate() } } }

	init {
		clipChildren = false
		titleView?.let(::addView)
		addView(list)
		list.adapter = adapter
		if (selected > 0) jump(selected)
	}

	override fun onMeasure(w: Int, h: Int) {
		val width = MeasureSpec.getSize(w)
		titleView?.measure(MeasureSpec.makeMeasureSpec(width - 2 * side, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(titleH, MeasureSpec.AT_MOST))
		list.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(spec.height, MeasureSpec.EXACTLY))
		setMeasuredDimension(width, titleH + spec.height)
	}

	override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
		titleView?.let { it.layout(side, 0, side + it.measuredWidth, it.measuredHeight) }
		list.layout(0, titleH, r - l, titleH + spec.height)
	}

	override fun hasOverlappingRendering() = false

	fun fade(all: Float, title: Float) {
		if (alpha != all) alpha = all
		titleView?.let { if (it.alpha != title) it.alpha = title }
	}

	private inline fun eachCard(f: (Card) -> Unit) { for (i in 0 until list.childCount) f(list.getChildAt(i) as Card) }

	/** Solo las filas cercanas a la pantalla retienen imágenes. */
	fun setLoading(on: Boolean) {
		if (loading == on) return
		loading = on
		eachCard { if (on) it.loadImage() else { it.release(); it.invalidate() } }
	}

	private fun offsetFor(position: Int): Int {
		val view = (if (width > 0) width else resources.displayMetrics.widthPixels) - 2 * side
		val max = (row.items.size * spec.step - spec.gap - view).coerceAtLeast(0)
		val x = position * spec.step
		var o = scroll.target.toInt()
		// Siempre queda visible la tarjeta siguiente (o la anterior)
		if (x + spec.step + spec.imageW > o + view) o = x + spec.step + spec.imageW - view
		if (x - spec.step < o) o = x - spec.step
		return o.coerceIn(0, max)
	}

	/** Mueve la selección. Devuelve false si ya está en el borde. */
	fun move(delta: Int): Boolean {
		val next = selected + delta
		if (next !in row.items.indices) return false
		// Si la tarjeta todavía no existe se ignora esta repetición: la próxima llega en 50 ms
		val view = manager.findViewByPosition(next) ?: return true
		selected = next
		view.requestFocus()
		scroll.to(offsetFor(next).toFloat())
		onSelect?.invoke(next)
		return true
	}

	fun focusSelected(): Boolean = manager.findViewByPosition(selected)?.requestFocus() ?: run {
		// Tras un salto largo la tarjeta recién existe en la próxima ubicación
		afterLayout { manager.findViewByPosition(selected)?.requestFocus() }
		true
	}

	private fun afterLayout(action: () -> Unit) = list.viewTreeObserver.addOnGlobalLayoutListener(object : android.view.ViewTreeObserver.OnGlobalLayoutListener {
		override fun onGlobalLayout() { list.viewTreeObserver.removeOnGlobalLayoutListener(this); action() }
	}).also { list.requestLayout() }

	fun jump(position: Int) {
		if (row.items.isEmpty()) return
		selected = position.coerceIn(row.items.indices)
		scroll.snap(offset.toFloat())
		offset = offsetFor(selected)
		scroll.snap(offset.toFloat())
		val first = offset / spec.step
		manager.scrollToPositionWithOffset(first, first * spec.step - offset)
	}

	fun update(next: Row) {
		if (next.items == row.items) { row = next; return }
		val hadFocus = list.hasFocus()
		val id = row.items.getOrNull(selected)?.id
		row = next
		adapter.notifyDataSetChanged()
		jump(next.items.indexOfFirst { it.id == id }.takeIf { it > 0 } ?: 0)
		if (hadFocus) afterLayout { focusSelected() }
	}

	companion object {
		const val SIDE = 48
		private const val TITLE = 34
		fun heightOf(context: Context, style: RowStyle) = context.dp(TITLE) + CardSpec.of(context, style).height
	}
}
