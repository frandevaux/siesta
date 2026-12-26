package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.graphics.Rect
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Toast
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import tv.siesta.app
import tv.siesta.data.Item
import tv.siesta.data.Library
import tv.siesta.data.RowStyle
import tv.siesta.data.Sort
import tv.siesta.data.VIDEOS

/** Biblioteca completa, en grilla de pósters. */
class GridPage(private val host: MainActivity, private val library: Library) : FrameLayout(host), Screen {
	private val scope = host.scope + SupervisorJob(host.scope.coroutineContext[Job])
	private val spec = CardSpec.of(host, RowStyle.POSTER)
	private val filterable = library.types != "BoxSet"
	private val videos = library.types == VIDEOS
	// Los videos llevan el nombre siempre a la vista, en dos renglones
	private val rowStep = spec.height + dp(if (videos) 28 else 8)
	private val headroom = dp(if (filterable) 126 else 84)
	private var sort = host.app.prefs.sort(library.types)
	private var genre: String? = null
	private var unplayed = false
	private var genres = emptyList<String>()
	private val filters = LinearLayout(host).apply { clipChildren = false; clipToPadding = false }
	private val empty = host.label(18f, Fonts.medium, TEXT_2).apply { text = tr(R.string.nothing_matches); visibility = GONE }
	private var items = emptyList<Item>()
	private var selected = 0
	private var offset = 0
	private var current = false
	private var loading: Job? = null
	override val view: View get() = this

	private val manager = object : GridLayoutManager(host, COLUMNS) {
		override fun onRequestChildFocus(parent: RecyclerView, state: RecyclerView.State, child: View, focused: View?) = true
		override fun requestChildRectangleOnScreen(parent: RecyclerView, child: View, rect: Rect, immediate: Boolean, focusedChildVisible: Boolean) = false
		override fun calculateExtraLayoutSpace(state: RecyclerView.State, extra: IntArray) { extra[0] = rowStep; extra[1] = rowStep }
		override fun onInterceptFocusSearch(focused: View, direction: Int) = focused
	}
	private val list = RecyclerView(host).apply {
		layoutManager = manager
		itemAnimator = null
		clipChildren = false
		clipToPadding = false
		overScrollMode = OVER_SCROLL_NEVER
		setHasFixedSize(true)
		isFocusable = false
		setPadding(dp(RowView.SIDE), headroom, dp(RowView.SIDE) - spec.gap, dp(20))
	}
	private val scroll = Spring(0f, 12f) { v ->
		val d = v.toInt() - offset
		if (d != 0) { offset += d; list.scrollBy(0, d) }
		filters.translationY = -v
		filters.alpha = (1 - v / dp(70f)).coerceIn(0f, 1f)
		if (current) host.scrolled(this, v)
	}
	private val appear = Spring(1f, 14f, .01f) { list.alpha = it }

	private class Holder(val card: Card) : RecyclerView.ViewHolder(card)
	private val adapter = object : RecyclerView.Adapter<Holder>() {
		init { setHasStableIds(true) }
		override fun getItemCount() = items.size
		override fun getItemId(position: Int) = items[position].stableId
		override fun onCreateViewHolder(parent: ViewGroup, type: Int) = Holder(Card(context, spec, twoLines = videos).apply {
			layoutParams = GridLayoutManager.LayoutParams(spec.imageW, spec.height).apply { bottomMargin = rowStep - spec.height }
			setOnClickListener { v -> (v as Card).item?.let(host::open) }
		})
		override fun onBindViewHolder(h: Holder, position: Int) = h.card.bind(items[position], current)
		override fun onViewRecycled(h: Holder) = h.card.release()
	}

	init {
		clipChildren = false
		addView(list, LayoutParams(-1, -1))
		list.adapter = adapter
		addView(empty, LayoutParams(-2, -2, Gravity.CENTER))
		if (filterable) {
			addView(filters, LayoutParams(-2, dp(34)).apply { leftMargin = dp(RowView.SIDE); topMargin = dp(78) })
			paintFilters()
		}
		refresh()
	}

	override fun hasOverlappingRendering() = false

	override fun refresh() {
		loading?.cancel()
		loading = scope.launch {
			try {
				// Al azar, actualizar no vuelve a barajar: lo que ya estaba queda en su lugar y lo nuevo va al final
				val places = if (sort == Sort.RANDOM) items.withIndex().associate { it.value.id to it.index } else emptyMap()
				val next = host.app.api.library(library, sort, genre, unplayed).sortedBy { if (places.isEmpty()) 0 else places[it.id] ?: Int.MAX_VALUE }
				if (filterable && genres.isEmpty()) launch {
					genres = runCatching { host.app.api.genres(library) }.getOrDefault(emptyList())
					if (videos && genres.isNotEmpty()) paintFilters()
				}
				empty.visibility = if (next.isEmpty()) VISIBLE else GONE
				if (next == items) return@launch
				val first = items.isEmpty()
				val focused = list.hasFocus()
				val id = items.getOrNull(selected)?.id
				items = next
				adapter.notifyDataSetChanged()
				if (first) manager.scrollToPositionWithOffset(0, 0)
				selected = next.indexOfFirst { it.id == id }.coerceAtLeast(0)
				if (first) { appear.snap(0f); appear.to(1f) }
				if (current) host.backdrop.show(items.firstNotNullOfOrNull { it.backdrop }, true)
				if (focused) list.post { focusContent() }
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				Toast.makeText(host, tr(R.string.library_failed), Toast.LENGTH_LONG).show()
			}
		}
	}

	private fun paintFilters() {
		val focused = (0 until filters.childCount).firstOrNull { filters.getChildAt(it).isFocused }
		filters.removeAllViews()
		fun add(text: String, action: () -> Unit) = filters.addView(
			Pill(host, text) { action() }.apply { textSize = 13f; setPadding(dp(16), 0, dp(16), 0) },
			LinearLayout.LayoutParams(-2, -1).apply { rightMargin = dp(10) },
		)
		if (videos) add(tr(R.string.shuffle)) { host.shuffle(items, library.parent) }
		add(tr(R.string.sort_button, sort.label)) { host.choose(tr(R.string.sort_by), Sort.entries.filter { !videos || !it.rated }.map { s -> Option(s.label, s == sort) { sort = s; host.app.prefs.setSort(library.types, s); refilter() } }) }
		fun genre() = add(genre ?: tr(R.string.genre)) {
			host.choose(tr(R.string.genre), listOf(Option(tr(R.string.all_genres), genre == null) { genre = null; refilter() }) +
				genres.map { g -> Option(g, g == genre) { genre = g; refilter() } })
		}
		if (!videos) genre()
		add((if (unplayed) "✓  " else "") + tr(R.string.unwatched)) { unplayed = !unplayed; refilter() }
		// Los videos no suelen tener género. Va al final porque aparece cuando se sabe
		if (videos && genres.isNotEmpty()) genre()
		if (focused != null) filters.getChildAt(focused).requestFocus()
	}

	private fun refilter() {
		paintFilters()
		selected = 0
		scroll.snap(0f)
		items = emptyList()
		adapter.notifyDataSetChanged()
		refresh()
	}

	private fun eachCard(f: (Card) -> Unit) { for (i in 0 until list.childCount) f(list.getChildAt(i) as Card) }

	private fun targetFor(position: Int): Float {
		val row = position / COLUMNS
		val rows = (items.size + COLUMNS - 1) / COLUMNS
		val max = (headroom + rows * rowStep + dp(20) - height).coerceAtLeast(0)
		// La primera fila deja ver las pestañas; en las demás queda asomada la anterior
		return (if (row == 0) 0 else row * rowStep + headroom - dp(110)).coerceIn(0, max).toFloat()
	}

	private fun select(position: Int): Boolean {
		val card = manager.findViewByPosition(position) ?: return false
		selected = position
		card.requestFocus()
		scroll.to(targetFor(position))
		return true
	}

	override fun onKey(code: Int): Boolean {
		if (filters.hasFocus()) {
			fun move(d: Int) = filters.getChildAt(filters.indexOfChild(filters.focusedChild) + d)?.requestFocus()
			when (code) {
				KeyEvent.KEYCODE_DPAD_LEFT -> move(-1)
				KeyEvent.KEYCODE_DPAD_RIGHT -> move(1)
				KeyEvent.KEYCODE_DPAD_UP -> host.focusNav()
				KeyEvent.KEYCODE_DPAD_DOWN -> if (items.isNotEmpty()) select(selected)
				else -> return false
			}
			return true
		}
		val column = selected % COLUMNS
		when (code) {
			KeyEvent.KEYCODE_DPAD_LEFT -> if (column > 0) select(selected - 1)
			KeyEvent.KEYCODE_DPAD_RIGHT -> if (column < COLUMNS - 1 && selected + 1 < items.size) select(selected + 1)
			KeyEvent.KEYCODE_DPAD_UP -> if (selected < COLUMNS) { if (filterable) filters.getChildAt(0).requestFocus() else host.focusNav() } else select(selected - COLUMNS)
			KeyEvent.KEYCODE_DPAD_DOWN -> if (selected / COLUMNS < (items.size - 1) / COLUMNS) select(minOf(selected + COLUMNS, items.size - 1))
			else -> return false
		}
		return true
	}

	override fun focusContent() = if (items.isNotEmpty()) select(selected) else filterable && filters.getChildAt(0).requestFocus()

	override fun enter(animate: Boolean, focus: Boolean) {
		current = true
		visibility = VISIBLE
		eachCard(Card::loadImage)
		if (animate) { appear.snap(0f); appear.to(1f) }
		host.scrolled(this, scroll.value)
		host.backdrop.show(items.firstNotNullOfOrNull { it.backdrop }, true)
		if (focus) focusContent()
	}

	override fun leave() {
		current = false
		visibility = GONE
		eachCard(Card::release)
	}

	override fun destroy() = scope.cancel()

	override fun toTop(): Boolean {
		if (selected < COLUMNS || filters.hasFocus()) return false
		selected = 0
		scroll.snap(0f)
		manager.scrollToPositionWithOffset(0, 0)
		offset = 0
		list.post { focusContent() }
		return true
	}

	private companion object { const val COLUMNS = 6 }
}
