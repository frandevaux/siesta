package tv.siesta.ui

import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import tv.siesta.app

/** Dirección del servidor (a mano) y Quick Connect. */
class Login(private val host: MainActivity) : LinearLayout(host) {
	private val scope = host.scope + SupervisorJob(host.scope.coroutineContext[Job])
	private val session = host.app.session
	private val title = host.label(34f, Fonts.display)
	private val help = host.label(16f, Fonts.regular, TEXT_2, 3).apply { gravity = Gravity.CENTER; setLineSpacing(0f, 1.2f) }
	private val code = host.label(76f, Fonts.display).apply { letterSpacing = .12f }
	private val address = EditText(host).apply {
		inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
		imeOptions = EditorInfo.IME_ACTION_GO
		typeface = Fonts.medium
		textSize = 20f
		gravity = Gravity.CENTER
		setTextColor(TEXT)
		setSingleLine()
		hint = "192.168.1.10:8096"
		setHintTextColor(TEXT_3)
		setOnEditorActionListener { _, _, _ -> connect(); true }
	}
	private val button = Pill(host, "Conectar") { if (address.visibility == VISIBLE) connect() else askServer() }
	private var job: Job? = null

	init {
		orientation = VERTICAL
		gravity = Gravity.CENTER
		clipChildren = false
		fun add(v: android.view.View, top: Int, w: Int = WRAP_CONTENT, h: Int = WRAP_CONTENT) = addView(v, LayoutParams(w, h).apply { topMargin = dp(top) })
		add(title, 0)
		add(help, 14, dp(560))
		add(address, 26, dp(420), dp(52))
		add(code, 30)
		add(button, 30, WRAP_CONTENT, dp(42))
		if (session.server.isEmpty()) askServer() else quickConnect()
	}

	fun destroy() = scope.cancel()

	private fun askServer(error: String? = null) {
		job?.cancel()
		title.text = "Tu servidor Jellyfin"
		help.text = error ?: "Escribí la dirección como aparece en el navegador."
		address.visibility = VISIBLE
		code.visibility = GONE
		button.text = "Conectar"
		address.setText(session.server.removePrefix("http://"))
		address.post { address.requestFocus() }
	}

	private fun connect() {
		val typed = address.text.toString().trim().trimEnd('/')
		if (typed.isEmpty()) return
		val url = if (typed.startsWith("http")) typed else "http://$typed"
		help.text = "Conectando…"
		job?.cancel()
		job = scope.launch {
			try {
				host.app.api.publicInfo(url)
				session.server = url
				host.getSystemService(android.view.inputmethod.InputMethodManager::class.java).hideSoftInputFromWindow(windowToken, 0)
				quickConnect()
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				askServer("No encontré un servidor Jellyfin en $typed.")
			}
		}
	}

	private fun quickConnect() {
		title.text = "Quick Connect"
		help.text = "En otro dispositivo con la sesión iniciada, abrí Usuario → Quick Connect e ingresá este código."
		address.visibility = GONE
		code.visibility = VISIBLE
		code.text = "······"
		button.text = "Cambiar servidor"
		button.requestFocus()
		job?.cancel()
		job = scope.launch {
			while (true) {
				try {
					val (shown, secret) = host.app.api.quickConnectStart()
					code.text = shown
					// El servidor vence los códigos a los 10 minutos: se pide otro un poco antes
					repeat(280) {
						delay(2000)
						if (host.app.api.quickConnectReady(secret)) {
							host.app.api.quickConnectLogin(secret)
							host.loggedIn()
							return@launch
						}
					}
				} catch (e: CancellationException) { throw e } catch (e: Exception) {
					help.text = "Quick Connect no respondió (${e.message}). Reintentando…"
					delay(3000)
				}
			}
		}
	}
}
