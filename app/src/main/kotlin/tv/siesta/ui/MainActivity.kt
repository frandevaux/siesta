package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.Toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import tv.siesta.app
import tv.siesta.data.DeviceProfile
import tv.siesta.data.Item
import tv.siesta.data.Library
import tv.siesta.data.TvHome
import tv.siesta.data.VIDEOS
import tv.siesta.data.reshuffle
import tv.siesta.player.PlayerActivity

class MainActivity : Activity() {
	val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
	lateinit var backdrop: Backdrop
		private set
	private lateinit var root: FrameLayout
	private val pages = ArrayList<Screen>()
	private lateinit var nav: Nav
	private var login: Login? = null
	private var starting: Job? = null
	private var reported = false
	private var home: HomePage? = null
	private var videos: Library? = null

	override fun onCreate(state: Bundle?) {
		super.onCreate(state)
		Fonts.init(this)
		// El fondo ya cubre la pantalla: sin esto se pintaría dos veces
		window.setBackgroundDrawable(null)
		backdrop = Backdrop(this, scope)
		root = FrameLayout(this).apply { clipChildren = false; addView(backdrop) }
		nav = Nav(this, ::showTab) { pages.lastOrNull()?.focusContent() }
		showVideos(null)
		nav.visibility = View.GONE
		root.addView(nav, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(20) })
		setContentView(root)
		if (app.session.loggedIn) push(HomePage(this)) else showLogin()
		if (state == null) playFrom(intent)
		scope.launch { app.changes.drop(1).collect { (listOfNotNull(home as Screen?) + pages).distinct().forEach(Screen::refresh) } }
	}

	override fun onNewIntent(intent: Intent) {
		super.onNewIntent(intent)
		playFrom(intent)
	}

	/** Lo elegido en el inicio de la tele: continuar reproduce, lo agregado abre su ficha. */
	private fun playFrom(intent: Intent) {
		val play = intent.getStringExtra(PLAY)
		val id = play ?: intent.getStringExtra(OPEN) ?: return
		if (!app.session.loggedIn || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
		scope.launch {
			try { app.api.item(id).let { if (play != null) play(it) else open(it) } } catch (e: CancellationException) { throw e } catch (e: Exception) {
				Toast.makeText(this@MainActivity, tr(R.string.open_failed, e.message.orEmpty()), Toast.LENGTH_LONG).show()
			}
		}
	}

	@Deprecated("Deprecated in Java")
	override fun onActivityResult(request: Int, result: Int, data: Intent?) {
		super.onActivityResult(request, result, data)
		pages.lastOrNull()?.refresh()
	}

	override fun onStart() {
		super.onStart()
		home?.returned()
		watching = scope.launch {
			// Mientras tanto se pudo ver algo en otro aparato
			if (hiddenAt != 0L && SystemClock.elapsedRealtime() - hiddenAt > WATCH_MS) app.changed()
			while (true) {
				// Con un panel abierto se espera: cambiar lo de atrás le sacaría el foco
				while (panel != null) delay(500)
				if (app.session.loggedIn) runCatching { checkLibrary() }
				delay(WATCH_MS)
			}
		}
	}

	override fun onStop() {
		super.onStop()
		watching?.cancel()
		hiddenAt = SystemClock.elapsedRealtime()
	}

	private var watching: Job? = null
	private var hiddenAt = 0L
	private var mark: String? = null

	/** Si en el servidor se agregó o se sacó algo, se refrescan las pantallas. */
	private suspend fun checkLibrary() {
		val now = app.api.libraryMark()
		val before = mark
		mark = now
		if (before != null && before != now) app.changed()
	}

	/** Pedido a mano, desde Ajustes. */
	fun refreshAll() {
		scope.launch {
			val ok = try { mark = app.api.libraryMark(); true } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
			if (ok) app.changed()
			Toast.makeText(this@MainActivity, tr(if (ok) R.string.refreshed else R.string.no_connection), Toast.LENGTH_SHORT).show()
		}
	}

	override fun onDestroy() {
		scope.cancel()
		super.onDestroy()
	}

	private var panel: Panel? = null
	private var beforePanel: View? = null
	private var scrim: View? = null

	fun choose(title: String, options: List<Option>) {
		closePanel()
		beforePanel = currentFocus
		scrim = View(this).also { it.setBackgroundColor(0x99000000.toInt()); root.addView(it, FrameLayout.LayoutParams(-1, -1)) }
		panel = Panel(this, title, options, ::closePanel).also {
			root.addView(it, FrameLayout.LayoutParams(dp(360), -2, Gravity.CENTER).apply { topMargin = dp(36); bottomMargin = dp(36) })
		}
	}

	private fun closePanel() {
		val p = panel ?: return
		panel = null
		root.removeView(p)
		scrim?.let(root::removeView)
		scrim = null
		beforePanel?.takeIf { it.isAttachedToWindow }?.requestFocus() ?: pages.lastOrNull()?.focusContent()
	}

	fun firstContent() {
		if (reported) return
		reported = true
		root.post { reportFullyDrawn() }
		// Se deja listo para que el primer tr(R.string.play) no espere
		scope.launch(Dispatchers.Default) { DeviceProfile.json }
	}

	private fun showLogin() {
		login = Login(this).also { root.addView(it, FrameLayout.LayoutParams(-1, -1)) }
	}

	fun loggedIn() {
		login?.let { it.destroy(); root.removeView(it) }
		login = null
		push(HomePage(this))
	}

	fun sessionExpired() {
		if (login != null) return
		app.session.logout()
		mark = null
		app.prefs.clearMixes()
		app.prefs.clearFeatured()
		app.scope.launch { TvHome.sync(app, emptyList(), emptyList()) }
		(listOfNotNull(home as Screen?) + pages).distinct().forEach { it.destroy(); root.removeView(it.view) }
		home = null
		pages.clear()
		nav.reset()
		showVideos(null)
		nav.visibility = View.GONE
		backdrop.show(null, false)
		showLogin()
	}

	val navFocused get() = nav.hasFocus()
	fun focusNav() { if (pages.size == 1) nav.focusTab() }

	/** Las pestañas solo existen en las pantallas de primer nivel y se van al bajar. */
	fun scrolled(page: Screen, y: Float) {
		if (pages.size == 1 && pages[0] === page) nav.fade(y / dp(24f))
	}

	/** La pestaña de videos existe solo si el servidor tiene una biblioteca de ese tipo. */
	fun showVideos(library: Library?) {
		videos = library
		nav.setTabs(buildMap {
			put(Tab.HOME, tr(R.string.tab_home))
			put(Tab.MOVIES, tr(R.string.movies))
			put(Tab.SHOWS, tr(R.string.shows))
			if (library != null) put(Tab.VIDEOS, library.name)
			put(Tab.COLLECTIONS, tr(R.string.collections))
			put(Tab.SEARCH, tr(R.string.tab_search))
			put(Tab.SETTINGS, tr(R.string.tab_settings))
		})
	}

	private fun showTab(tab: Tab) {
		if (pages.size != 1) return
		val old = pages[0]
		// Inicio queda armado para volver al instante; las grillas se liberan
		val page: Screen = when (tab) {
			Tab.HOME -> home ?: return
			Tab.MOVIES -> GridPage(this, Library("Movie"))
			Tab.SHOWS -> GridPage(this, Library("Series"))
			Tab.VIDEOS -> GridPage(this, videos ?: return)
			Tab.COLLECTIONS -> GridPage(this, Library("BoxSet"))
			Tab.SEARCH -> SearchPage(this)
			Tab.SETTINGS -> SettingsPage(this)
		}
		if (page === old) return
		old.leave()
		if (old !== home) { old.destroy(); root.removeView(old.view) }
		if (page.view.parent == null) root.addView(page.view, root.indexOfChild(nav), FrameLayout.LayoutParams(-1, -1))
		pages[0] = page
		page.enter(true, focus = false)
	}

	private fun push(page: Screen) {
		if (page is HomePage) home = page
		root.addView(page.view, root.indexOfChild(nav), FrameLayout.LayoutParams(-1, -1))
		pages.lastOrNull()?.leave()
		pages.add(page)
		nav.visibility = if (pages.size == 1) View.VISIBLE else View.GONE
		page.enter(pages.size > 1)
	}

	fun open(item: Item) = push(DetailPage(this, item))

	/** Mezcla esos títulos; [mix] es la biblioteca o colección que queda a mano en Inicio. */
	fun shuffle(items: List<Item>, mix: String?) = start(mix, shuffle = true) { items }

	fun play(item: Item, fromStart: Boolean = false, shuffle: Boolean = false) = start(item.id, fromStart, shuffle) {
		when (item.type) {
			"Series" -> if (shuffle) app.api.shufflable(item.id) else listOfNotNull(app.api.nextUp(item.id) ?: app.api.episodes(item.id).firstOrNull())
			"BoxSet", "Season" -> app.api.playable(item.id)
			"CollectionFolder" -> app.api.library(Library(VIDEOS, item.id))
			else -> listOf(item)
		}
	}

	private fun start(mix: String?, fromStart: Boolean = false, shuffle: Boolean = false, titles: suspend () -> List<Item>) {
		if (starting?.isActive == true) return
		starting = scope.launch {
			try {
				val queue = titles().let { if (shuffle) reshuffle(it) else it }
				val first = queue.firstOrNull() ?: return@launch Toast.makeText(this@MainActivity, tr(R.string.nothing_to_play), Toast.LENGTH_SHORT).show()
				startActivity(Intent(this@MainActivity, PlayerActivity::class.java)
					.putExtra(PlayerActivity.IDS, queue.map { it.id }.toTypedArray())
					.putExtra(PlayerActivity.AMBIENT, shuffle)
					.putExtra(PlayerActivity.START, if (fromStart || shuffle || queue.size > 1) 0L else first.positionMs))
				if (shuffle && mix != null) { app.prefs.addMix(mix); app.changed() }
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				Toast.makeText(this@MainActivity, tr(R.string.play_failed_why, e.message.orEmpty()), Toast.LENGTH_LONG).show()
			}
		}
	}

	/** Última vez que se tocó el control. */
	var lastKey = 0L
		private set

	override fun dispatchKeyEvent(event: KeyEvent): Boolean {
		lastKey = SystemClock.uptimeMillis()
		panel?.let { p ->
			if (event.keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_RIGHT) {
				if (event.action == KeyEvent.ACTION_DOWN) when (event.keyCode) {
					KeyEvent.KEYCODE_DPAD_UP -> p.move(-1)
					KeyEvent.KEYCODE_DPAD_DOWN -> p.move(1)
				}
				return true
			}
			return super.dispatchKeyEvent(event)
		}
		val page = pages.lastOrNull()
		if (page != null && event.keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_RIGHT) {
			if (event.action == KeyEvent.ACTION_DOWN) when {
				!nav.hasFocus() -> page.onKey(event.keyCode)
				event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT -> nav.move(-1)
				event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT -> nav.move(1)
				event.keyCode == KeyEvent.KEYCODE_DPAD_DOWN -> { nav.flush(); pages.last().focusContent() }
			}
			return true
		}
		return super.dispatchKeyEvent(event)
	}

	@Deprecated("Deprecated in Java")
	override fun onBackPressed() {
		val page = pages.lastOrNull()
		when {
			panel != null -> closePanel()
			page == null -> if (login?.back() != true) finish()
			pages.size == 1 -> when {
				!nav.hasFocus() && page.toTop() -> Unit
				nav.selected == 0 -> moveTaskToBack(true)
				nav.hasFocus() -> nav.home()
				else -> nav.focusTab()
			}
			else -> {
				pages.removeAt(pages.lastIndex)
				page.leave()
				page.destroy()
				root.removeView(page.view)
				pages.last().enter(true)
			}
		}
	}

	companion object {
		const val PLAY = "play"
		const val OPEN = "open"
		private const val WATCH_MS = 60_000L
	}

	override fun onTrimMemory(level: Int) {
		super.onTrimMemory(level)
		if (level >= TRIM_MEMORY_UI_HIDDEN) app.images.memoryCache?.clear()
	}
}
