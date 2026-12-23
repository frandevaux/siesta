package tv.siesta.ui

import tv.siesta.R
import tv.siesta.data.tr
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import androidx.core.widget.doAfterTextChanged
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import tv.siesta.app

/** Busca mientras se escribe. El micrófono del teclado de la tele también sirve para dictar. */
class SearchPage(host: MainActivity) : Page(host) {
	override val headerHeight = dp(150)
	private val keyboard = host.getSystemService(InputMethodManager::class.java)
	private var job: Job? = null
	private val message = host.label(17f, Fonts.medium, TEXT_2)
	private val input = EditText(host).apply {
		hint = tr(R.string.search_hint)
		textSize = 19f
		typeface = Fonts.medium
		setTextColor(TEXT)
		setHintTextColor(TEXT_3)
		setSingleLine()
		inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
		imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
		setPadding(dp(24), 0, dp(24), 0)
		val bg = GradientDrawable().apply { cornerRadius = 999f; setColor(0x24FFFFFF) }
		background = bg
		setOnFocusChangeListener { _, f -> bg.setColor(if (f) 0x4DFFFFFF else 0x24FFFFFF) }
		setOnClickListener { keyboard.showSoftInput(this, 0) }
		doAfterTextChanged { search(it?.toString().orEmpty().trim()) }
		setOnEditorActionListener { _, _, _ ->
			keyboard.hideSoftInputFromWindow(windowToken, 0)
			if (rows.isNotEmpty()) onKey(KeyEvent.KEYCODE_DPAD_DOWN)
			true
		}
	}
	private val bar = FrameLayout(host).apply {
		clipChildren = false
		addView(input, FrameLayout.LayoutParams(dp(560), dp(48)).apply { leftMargin = dp(RowView.SIDE); topMargin = dp(80) })
		addView(message, FrameLayout.LayoutParams(-2, dp(28)).apply { leftMargin = dp(RowView.SIDE + 24); topMargin = dp(140) })
	}
	override val header = object : Header {
		override val view: View get() = bar
		override fun fade(amount: Float) { bar.alpha = 1 - amount.coerceIn(0f, 1f) }
		override fun focus() = input.requestFocus()
		override fun move(delta: Int): Boolean {
			input.setSelection((input.selectionStart + delta).coerceIn(0, input.length()))
			return true
		}
	}

	init { addView(bar) }

	override fun refresh() = search(input.text.toString().trim())

	private fun search(text: String) {
		job?.cancel()
		if (text.length < 2) { message.text = ""; setRows(emptyList()); return }
		job = scope.launch {
			delay(300)
			try {
				val found = host.app.api.search(text)
				message.text = if (found.isEmpty()) tr(R.string.no_results, text) else ""
				setRows(found)
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				message.text = tr(R.string.search_failed)
			}
		}
	}
}
