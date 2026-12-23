package tv.siesta.ui

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.launch
import tv.siesta.BuildConfig
import tv.siesta.app
import tv.siesta.data.LATIN
import tv.siesta.player.PlayerActivity
import tv.siesta.player.ScreenOff

class SettingsPage(private val host: MainActivity) : ScrollView(host), Screen {
	private val prefs = host.app.prefs
	private val list = LinearLayout(host).apply {
		orientation = LinearLayout.VERTICAL
		setPadding(0, dp(84), 0, dp(30))
	}
	override val view: View get() = this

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
		val languages = listOf("" to "Apagados", LATIN to "Español latino", "es" to "Español", "en" to "Inglés", "pt" to "Portugués", "fr" to "Francés", "it" to "Italiano")
		section("Reproducción")
		pick("Subtítulos al empezar", languages, prefs.subtitleLanguage) { prefs.subtitleLanguage = it }
		pick("Tamaño de los subtítulos", listOf(.8f to "Chico", 1f to "Normal", 1.25f to "Grande", 1.5f to "Muy grande"), prefs.subtitleSize) { prefs.subtitleSize = it }
		pick("Intros y resúmenes", listOf("ask" to "Preguntar", "auto" to "Saltar solo", "off" to "No hacer nada"), prefs.intros) { prefs.intros = it }
		pick("Adelantar", listOf(10, 15, 30, 60).map { it to "$it s" }, prefs.forward) { prefs.forward = it }
		pick("Retroceder", listOf(5, 10, 15, 30).map { it to "$it s" }, prefs.back) { prefs.back = it }
		toggle("El temporizador apaga la tele", ScreenOff.allowed(host)) { on ->
			if (on) runCatching {
				@Suppress("DEPRECATION") host.startActivityForResult(ScreenOff.request(host), 0)
				// La pantalla del sistema no muestra dónde está el foco
				Toast.makeText(host, "Apretá abajo una vez y después OK para activar", Toast.LENGTH_LONG).show()
			}
				.onFailure { Toast.makeText(host, "Esta tele no lo permite", Toast.LENGTH_LONG).show() }
			else { ScreenOff.revoke(host); postDelayed(::build, 500) }
		}
		section("Imagen")
		pick("Calidad máxima", PlayerActivity.QUALITIES.map { (label, v) -> v to label }, prefs.maxMbps) { prefs.maxMbps = it }
		toggle("Ajustar la tele a los cuadros del video", prefs.matchRate) { prefs.matchRate = it }
		section("Cuenta")
		row("Servidor", host.app.session.server.substringAfter("://")) {}
		row("Cerrar sesión", "") {
			host.choose("¿Cerrar sesión en esta tele?", listOf(
				Option("Cancelar", selected = true) {},
				Option("Cerrar sesión") { host.scope.launch { host.app.api.signOut(); host.sessionExpired() } },
			))
		}
		row("Versión", BuildConfig.VERSION_NAME) {}
		if (focused != null) list.getChildAt(focused).requestFocus()
	}

	private fun section(name: String) = list.addView(host.label(13f, Fonts.semibold, TEXT_3).apply { text = name },
		LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dp(20); topMargin = dp(14); bottomMargin = dp(8) })

	private fun <T> pick(name: String, options: List<Pair<T, String>>, current: T, set: (T) -> Unit) =
		row(name, options.firstOrNull { it.first == current }?.second.orEmpty()) {
			host.choose(name, options.map { (v, label) -> Option(label, v == current) { set(v); build() } })
		}

	private fun toggle(name: String, on: Boolean, set: (Boolean) -> Unit) = row(name, if (on) "Sí" else "No") { set(!on); build() }

	private fun row(name: String, value: String, action: () -> Unit) {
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
