package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.os.SystemClock
import android.text.InputType
import android.text.TextUtils
import android.util.Log
import android.text.method.PasswordTransformationMethod
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.view.inputmethod.InputMethodManager
import android.widget.LinearLayout
import androidx.core.widget.doAfterTextChanged
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import tv.siesta.app
import tv.siesta.data.HttpError
import tv.siesta.data.PORT
import tv.siesta.data.Server
import tv.siesta.data.ServerFinder
import tv.siesta.data.candidates

/** Dirección del servidor (encontrada en la red o a mano) y después Quick Connect o usuario y contraseña. */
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
	/** Los ya usados y los que se encuentran en la red. */
	private val servers = LinearLayout(host).apply { orientation = VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; clipChildren = false }
	private val listed = ArrayList<Server>()
	private val finder = ServerFinder(host.app.api.http)
	private var prefix: String? = null
	private var searching: Job? = null
	private var askedAt = 0L
	private val name = field(tr(R.string.username), InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD, EditorInfo.IME_ACTION_NEXT) { password.requestFocus() }
		.apply { setAutofillHints(View.AUTOFILL_HINT_USERNAME) }
	private val password: EditText = field(tr(R.string.password), InputType.TYPE_TEXT_VARIATION_PASSWORD, EditorInfo.IME_ACTION_GO) { enter() }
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
		add(servers, 16)
		add(name, 22, dp(420), dp(52))
		add(password, 10, dp(420), dp(52))
		add(code, 30)
		add(LinearLayout(host).apply {
			clipChildren = false
			addView(main, LayoutParams(WRAP_CONTENT, dp(42)))
			addView(other, LayoutParams(WRAP_CONTENT, dp(42)).apply { leftMargin = dp(14) })
		}, 30)
		// Lo que se va a probar, a la vista mientras se escribe
		address.doAfterTextChanged {
			if (step != Step.SERVER || !address.hasFocus()) return@doAfterTextChanged
			val first = candidates(it.toString(), prefix).firstOrNull()
			help.text = if (first == null) serverHelp() else tr(R.string.server_trying, first.removePrefix("http://"))
		}
		session.known.forEach(::list)
		if (session.server.isEmpty()) askServer() else quickConnect()
	}

	private fun list(s: Server) {
		if (listed.size >= 3 || listed.any { it.url == s.url }) return
		listed += s
		servers.addView(Pill(host, listOf(s.name, s.address).filter { it.isNotEmpty() }.joinToString("  ·  ")) { connect(listOf(s.url), s.address) }.apply {
			maxWidth = dp(520)
			maxLines = 1
			ellipsize = TextUtils.TruncateAt.END
		}, LayoutParams(WRAP_CONTENT, dp(40)).apply { topMargin = dp(10) })
		if (step == Step.SERVER) { servers.visibility = VISIBLE; suggest() }
	}

	/** Con un servidor a la vista alcanza con OK, salvo que ya se haya tocado algo. */
	private fun suggest() {
		if (listed.isNotEmpty() && address.hasFocus() && address.text.isEmpty() && host.lastKey <= askedAt) servers.getChildAt(0).requestFocus()
	}

	private fun serverHelp() = tr(when {
		listed.isNotEmpty() -> R.string.server_choose
		searching?.isActive == true -> R.string.server_searching
		else -> R.string.server_help
	})

	private fun search() {
		if (searching?.isActive == true) return
		searching = scope.launch {
			prefix = finder.prefix()?.also { address.hint = "${it}10:$PORT" }
			// Con la dirección a medio escribir o un aviso a la vista, el texto de ayuda no se toca
			fun update(before: String) { if (step == Step.SERVER && help.text.toString() == before) help.text = serverHelp() }
			val shown = tr(R.string.server_searching)
			finder.search { list(it); update(shown) }
			searching = null
			update(shown)
		}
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
		servers.visibility = if (next == Step.SERVER && listed.isNotEmpty()) VISIBLE else GONE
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
		if (error == null || searching == null) search()
		show(Step.SERVER, tr(R.string.your_server), error ?: serverHelp(), tr(R.string.connect), null)
		if (error == null) address.setText(session.server.removePrefix("http://"))
		askedAt = SystemClock.uptimeMillis()
		address.post { address.requestFocus(); suggest() }
	}

	private fun connect() {
		val typed = address.text.toString().trim().trimEnd('/')
		connect(candidates(typed, prefix).ifEmpty { return }, typed)
	}

	private fun connect(urls: List<String>, typed: String) {
		help.text = tr(R.string.connecting)
		job?.cancel()
		job = scope.launch {
			for (url in urls) try {
				val info = host.app.api.publicInfo(url)
				session.server = url
				Server(url, info.optString("ServerName")).let { session.remember(it); list(it) }
				hasCode = true
				hideKeyboard()
				return@launch quickConnect()
			} catch (e: CancellationException) { throw e } catch (e: Exception) { Log.i("Siesta", "Sin servidor en una dirección: ${e.javaClass.simpleName}") }
			askServer(tr(R.string.no_server, typed))
		}
	}

	private fun askPassword(notice: String? = null) {
		show(Step.PASSWORD, tr(R.string.sign_in), notice ?: tr(R.string.sign_in_help), tr(R.string.enter), if (hasCode) tr(R.string.use_quick_connect) else tr(R.string.change_server))
		name.post { name.requestFocus() }
	}

	private fun enter() {
		val user = name.text.toString().trim()
		if (user.isEmpty()) { name.requestFocus(); return }
		help.text = tr(R.string.entering)
		job?.cancel()
		job = scope.launch {
			try {
				host.app.api.passwordLogin(user, password.text.toString())
				hideKeyboard()
				host.loggedIn()
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				help.text = if (e is HttpError && e.code == 401) tr(R.string.wrong_password) else tr(R.string.sign_in_failed, e.message.orEmpty())
				password.setText("")
				password.requestFocus()
			}
		}
	}

	private fun quickConnect() {
		show(Step.CODE, "Quick Connect", tr(R.string.quick_connect_help), tr(R.string.use_password), tr(R.string.change_server))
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
					if (e is HttpError && e.code == 401) { hasCode = false; askPassword(tr(R.string.quick_connect_off)); return@launch }
					help.text = tr(R.string.quick_connect_retry, e.message.orEmpty())
					delay(3000)
				}
			}
		}
	}
}
