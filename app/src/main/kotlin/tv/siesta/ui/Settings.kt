package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.Locale
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import tv.siesta.BuildConfig
import tv.siesta.app
import tv.siesta.data.LATIN
import tv.siesta.data.Update
import tv.siesta.player.PlayerActivity
import tv.siesta.player.ScreenOff

class SettingsPage(private val host: MainActivity) : ScrollView(host), Screen {
	private val prefs = host.app.prefs
	private val list = LinearLayout(host).apply {
		orientation = LinearLayout.VERTICAL
		setPadding(0, dp(84), 0, dp(30))
	}
	override val view: View get() = this

	private var updateRow: TextView? = null
	private var updateState = ""
		set(v) { field = v; updateRow?.text = v }
	private var updating: Job? = null

	init {
		isVerticalScrollBarEnabled = false
		isFocusable = false
		addView(list, FrameLayout.LayoutParams(dp(600), -2, Gravity.CENTER_HORIZONTAL))
		build()
	}

	override fun onScrollChanged(l: Int, t: Int, oldl: Int, oldt: Int) {
		super.onScrollChanged(l, t, oldl, oldt)
		host.scrolled(this, t.toFloat())
	}

	private fun build() {
		val focused = (0 until list.childCount).firstOrNull { list.getChildAt(it).isFocused }
		list.removeAllViews()
		// Android ya sabe cómo se llama cada idioma en el de la tele
		fun name(code: String) = Locale.forLanguageTag(code).getDisplayLanguage(Locale.getDefault()).replaceFirstChar { it.titlecase(Locale.getDefault()) }
		val languages = listOf("" to tr(R.string.subtitles_off), "en" to name("en"), LATIN to tr(R.string.latin_spanish)) + listOf("es", "pt", "fr", "it", "de", "ja", "ko").map { it to name(it) }
		section(tr(R.string.section_playback))
		pick(tr(R.string.start_subtitles), languages, prefs.subtitleLanguage) { prefs.subtitleLanguage = it }
		pick(tr(R.string.subtitle_size), listOf(.8f to tr(R.string.size_small), 1f to tr(R.string.size_normal), 1.25f to tr(R.string.size_large), 1.5f to tr(R.string.size_huge)), prefs.subtitleSize) { prefs.subtitleSize = it }
		pick(tr(R.string.intros), listOf("ask" to tr(R.string.intros_ask), "auto" to tr(R.string.intros_auto), "off" to tr(R.string.intros_off)), prefs.intros) { prefs.intros = it }
		pick(tr(R.string.skip_forward), listOf(10, 15, 30, 60).map { it to tr(R.string.seconds, it) }, prefs.forward) { prefs.forward = it }
		pick(tr(R.string.skip_back), listOf(5, 10, 15, 30).map { it to tr(R.string.seconds, it) }, prefs.back) { prefs.back = it }
		toggle(tr(R.string.timer_turns_off), ScreenOff.allowed(host)) { on ->
			if (on) runCatching {
				@Suppress("DEPRECATION") host.startActivityForResult(ScreenOff.request(host), 0)
				// La pantalla del sistema no muestra dónde está el foco
				Toast.makeText(host, tr(R.string.timer_permission), Toast.LENGTH_LONG).show()
			}
				.onFailure { Toast.makeText(host, tr(R.string.not_allowed), Toast.LENGTH_LONG).show() }
			else { ScreenOff.revoke(host); postDelayed(::build, 500) }
		}
		section(tr(R.string.picture))
		pick(tr(R.string.max_quality), PlayerActivity.QUALITIES.map { (label, v) -> v to label }, prefs.maxMbps) { prefs.maxMbps = it }
		toggle(tr(R.string.match_rate), prefs.matchRate) { prefs.matchRate = it }
		section(tr(R.string.account))
		row(tr(R.string.server), host.app.session.server.substringAfter("://")) {}
		row(tr(R.string.refresh), "") { host.refreshAll() }
		row(tr(R.string.sign_out), "") {
			host.choose(tr(R.string.sign_out_ask), listOf(
				Option(tr(R.string.cancel), selected = true) {},
				Option(tr(R.string.sign_out)) { host.scope.launch { host.app.api.signOut(); host.sessionExpired() } },
			))
		}
		row(tr(R.string.version), BuildConfig.VERSION_NAME) {}
		updateRow = row(tr(R.string.update_find), updateState, ::findUpdate)
		if (focused != null) list.getChildAt(focused).requestFocus()
	}

	private fun findUpdate() {
		if (updating?.isActive == true) return
		updating = host.scope.launch {
			updateState = tr(R.string.update_searching)
			updateState = try {
				val found = host.app.updates.find(BuildConfig.VERSION_NAME)
				if (found != null) host.choose(tr(R.string.update_found, found.version), listOf(
					Option(tr(R.string.update_install), plain = true, focused = true) { install(found) },
					Option(tr(R.string.update_later), plain = true) {},
				))
				if (found == null) tr(R.string.update_none) else ""
			} catch (e: CancellationException) { throw e } catch (e: Exception) { updateFailed(e) }
		}
	}

	private fun install(update: Update) {
		updating = host.scope.launch {
			updateState = try {
				if (!allowInstalls()) "" else if (host.app.updates.install(update) { updateState = if (it < 100) tr(R.string.update_downloading, it) else tr(R.string.update_installing) }) tr(R.string.update_done) else ""
			} catch (e: CancellationException) { throw e } catch (e: Exception) { updateFailed(e) }
		}
	}

	/**
	 * Lleva al permiso para instalar y espera a que vuelvan. Se pide antes de bajar nada: si lo pidiera el instalador de
	 * Android, al darlo se cierra y habría que empezar de nuevo.
	 */
	private suspend fun allowInstalls(): Boolean {
		val packages = host.packageManager
		if (packages.canRequestPackageInstalls()) return true
		val screen = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${host.packageName}"))
		// Si la tele no tiene esa pantalla, que pregunte el instalador
		if (runCatching { host.startActivity(screen) }.isFailure) return true
		Toast.makeText(host, tr(R.string.update_permission), Toast.LENGTH_LONG).show()
		withTimeoutOrNull(5000) { while (host.hasWindowFocus()) delay(100) }
		while (!host.hasWindowFocus()) delay(200)
		return packages.canRequestPackageInstalls()
	}

	private fun updateFailed(e: Exception): String {
		Log.w("Siesta", "No se pudo actualizar", e)
		val why = if (e is UnknownHostException || e is ConnectException || e is SocketTimeoutException) tr(R.string.update_offline) else e.message ?: e.javaClass.simpleName
		Toast.makeText(host, tr(R.string.update_failed, why), Toast.LENGTH_LONG).show()
		return ""
	}

	private fun section(name: String) = list.addView(host.label(13f, Fonts.semibold, TEXT_3).apply { text = name },
		LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dp(20); topMargin = dp(14); bottomMargin = dp(8) })

	private fun <T> pick(name: String, options: List<Pair<T, String>>, current: T, set: (T) -> Unit) =
		row(name, options.firstOrNull { it.first == current }?.second.orEmpty()) {
			host.choose(name, options.map { (v, label) -> Option(label, v == current) { set(v); build() } })
		}

	private fun toggle(name: String, on: Boolean, set: (Boolean) -> Unit) = row(name, tr(if (on) R.string.yes else R.string.no)) { set(!on); build() }

	private fun row(name: String, value: String, action: () -> Unit): TextView {
		val bg = GradientDrawable().apply { cornerRadius = dp(12f); setColor(0xFF1C1C1E.toInt()) }
		val left = host.label(16f, Fonts.medium).apply { text = name }
		val right: TextView = host.label(15f, Fonts.regular, TEXT_2).apply { text = value }
		list.addView(LinearLayout(host).apply {
			gravity = Gravity.CENTER_VERTICAL
			setPadding(dp(20), 0, dp(20), 0)
			background = bg
			isFocusable = true
			isFocusableInTouchMode = true
			addView(left, LinearLayout.LayoutParams(0, -2, 1f))
			addView(right)
			setOnClickListener { action() }
			setOnFocusChangeListener { _, f ->
				bg.setColor(if (f) Color.WHITE else 0xFF1C1C1E.toInt())
				left.setTextColor(if (f) Color.BLACK else TEXT)
				right.setTextColor(if (f) 0x99000000.toInt() else TEXT_2)
			}
		}, LinearLayout.LayoutParams(-1, dp(46)).apply { bottomMargin = dp(6) })
		return right
	}

	private fun focusFrom(start: Int, step: Int): Boolean {
		var i = start
		while (i in 0 until list.childCount) {
			if (list.getChildAt(i).isFocusable) return list.getChildAt(i).requestFocus()
			i += step
		}
		return false
	}

	override fun onKey(code: Int): Boolean {
		val i = list.indexOfChild(list.focusedChild)
		when (code) {
			KeyEvent.KEYCODE_DPAD_DOWN -> focusFrom(i + 1, 1)
			KeyEvent.KEYCODE_DPAD_UP -> if (!focusFrom(i - 1, -1)) { smoothScrollTo(0, 0); host.focusNav() }
		}
		return true
	}

	override fun focusContent() = focusFrom(0, 1)
	override fun enter(animate: Boolean, focus: Boolean) {
		visibility = VISIBLE
		host.backdrop.show(null, true)
		host.scrolled(this, scrollY.toFloat())
		if (focus) focusContent()
	}
	override fun leave() { visibility = GONE }
	override fun destroy() = Unit
	override fun refresh() = build()
	override fun toTop() = (scrollY > 0).also { if (it) { focusContent(); scrollTo(0, 0) } }
}
