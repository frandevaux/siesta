package tv.siesta.ui

import android.text.InputType
import android.text.method.PasswordTransformationMethod
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.view.inputmethod.InputMethodManager
import android.widget.LinearLayout
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import tv.siesta.app
import tv.siesta.data.HttpError

/** Dirección del servidor (a mano) y después Quick Connect o usuario y contraseña. */
class Login(private val host: MainActivity) : LinearLayout(host) {
	private enum class Step { SERVER, CODE, PASSWORD }

	private val scope = host.scope + SupervisorJob(host.scope.coroutineContext[Job])
	private val session = host.app.session
	private var step = Step.SERVER
	/** Falso cuando el servidor tiene Quick Connect desactivado: ahí el código no es una opción. */
	private var hasCode = true
	private var job: Job? = null

	private val title = host.label(34f, Fonts.display)
	private val help = host.label(16f, Fonts.regular, TEXT_2, 3).apply { gravity = Gravity.CENTER; setLineSpacing(0f, 1.2f) }
	private val code = host.label(76f, Fonts.display).apply { letterSpacing = .12f }
	private val address = field("192.168.1.10:8096", InputType.TYPE_TEXT_VARIATION_URI, EditorInfo.IME_ACTION_GO) { connect() }
	private val name = field("Usuario", InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD, EditorInfo.IME_ACTION_NEXT) { password.requestFocus() }
		.apply { setAutofillHints(View.AUTOFILL_HINT_USERNAME) }
	private val password: EditText = field("Contraseña", InputType.TYPE_TEXT_VARIATION_PASSWORD, EditorInfo.IME_ACTION_GO) { enter() }
		.apply { setAutofillHints(View.AUTOFILL_HINT_PASSWORD) }
	private val main = Pill(host, "") { if (step == Step.SERVER) connect() else if (step == Step.CODE) askPassword() else enter() }
	private val other = Pill(host, "") { if (step == Step.CODE) askServer() else leavePassword() }

	init {
		orientation = VERTICAL
		gravity = Gravity.CENTER
		clipChildren = false
		fun add(v: View, top: Int, w: Int = WRAP_CONTENT, h: Int = WRAP_CONTENT) = addView(v, LayoutParams(w, h).apply { topMargin = dp(top) })
		add(title, 0)
		add(help, 14, dp(560))
		add(address, 26, dp(420), dp(52))
		add(name, 22, dp(420), dp(52))
		add(password, 10, dp(420), dp(52))
		add(code, 30)
		add(LinearLayout(host).apply {
			clipChildren = false
			addView(main, LayoutParams(WRAP_CONTENT, dp(42)))
			addView(other, LayoutParams(WRAP_CONTENT, dp(42)).apply { leftMargin = dp(14) })
		}, 30)
		if (session.server.isEmpty()) askServer() else quickConnect()
	}

	fun destroy() = scope.cancel()

	/** Atrás vuelve de la contraseña al paso anterior. */
	fun back(): Boolean = (step == Step.PASSWORD).also { if (it) leavePassword() }

	private fun leavePassword() = if (hasCode) quickConnect() else askServer()

	private fun field(hint: String, variation: Int, action: Int, done: () -> Unit) = EditText(host).apply {
		inputType = InputType.TYPE_CLASS_TEXT or variation
		imeOptions = action
		typeface = Fonts.medium
		textSize = 20f
		gravity = Gravity.CENTER
		setTextColor(TEXT)
		setSingleLine()
		// setSingleLine cambia cómo se muestra el texto: sin esto la contraseña quedaría a la vista
		if (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD) transformationMethod = PasswordTransformationMethod.getInstance()
		this.hint = hint
		setHintTextColor(TEXT_3)
		setOnEditorActionListener { _, _, _ -> done(); true }
	}

	private fun show(next: Step, heading: String, text: String, mainText: String, otherText: String?) {
		job?.cancel()
		step = next
		// El teclado de la tele ocupa la mitad de abajo y taparía la contraseña
		setPadding(0, 0, 0, if (next == Step.PASSWORD) dp(190) else 0)
		title.text = heading
		help.text = text
		address.visibility = if (next == Step.SERVER) VISIBLE else GONE
		name.visibility = if (next == Step.PASSWORD) VISIBLE else GONE
		password.visibility = name.visibility
		password.setText("")
		code.visibility = if (next == Step.CODE) VISIBLE else GONE
		main.text = mainText
		other.text = otherText.orEmpty()
		other.visibility = if (otherText != null) VISIBLE else GONE
	}

	private fun hideKeyboard() = host.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(windowToken, 0)

	private fun askServer(error: String? = null) {
		show(Step.SERVER, "Tu servidor Jellyfin", error ?: "Escribí la dirección como aparece en el navegador.", "Conectar", null)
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
				hasCode = true
				hideKeyboard()
				quickConnect()
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				askServer("No encontré un servidor Jellyfin en $typed.")
			}
		}
	}

	private fun askPassword(notice: String? = null) {
		show(Step.PASSWORD, "Iniciar sesión", notice ?: "Con tu usuario y contraseña de Jellyfin.", "Entrar", if (hasCode) "Usar Quick Connect" else "Cambiar servidor")
		name.post { name.requestFocus() }
	}

	private fun enter() {
		val user = name.text.toString().trim()
		if (user.isEmpty()) { name.requestFocus(); return }
		help.text = "Entrando…"
		job?.cancel()
		job = scope.launch {
			try {
				host.app.api.passwordLogin(user, password.text.toString())
				hideKeyboard()
				host.loggedIn()
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				help.text = if (e is HttpError && e.code == 401) "Usuario o contraseña incorrectos." else "No se pudo entrar: ${e.message}"
				password.setText("")
				password.requestFocus()
			}
		}
	}

	private fun quickConnect() {
		show(Step.CODE, "Quick Connect", "En otro dispositivo con la sesión iniciada, abrí Usuario → Quick Connect e ingresá este código.", "Usar contraseña", "Cambiar servidor")
		code.text = "······"
		main.requestFocus()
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
					if (e is HttpError && e.code == 401) { hasCode = false; askPassword("Este servidor no tiene Quick Connect activado. Entrá con tu usuario y contraseña."); return@launch }
					help.text = "Quick Connect no respondió (${e.message}). Reintentando…"
					delay(3000)
				}
			}
		}
	}
}
