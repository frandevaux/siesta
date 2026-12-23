package tv.siesta.data

import android.content.Context
import android.os.Build
import tv.siesta.BuildConfig
import java.util.UUID

/** Servidor y credenciales, en el almacenamiento privado de la app. */
class Session(context: Context) {
	private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

	val deviceId: String = prefs.getString("device", null)
		?: UUID.randomUUID().toString().also { prefs.edit().putString("device", it).apply() }
	var server: String = prefs.getString("server", "").orEmpty()
		set(v) { field = v; prefs.edit().putString("server", v).apply() }
	var token: String = prefs.getString("token", "").orEmpty()
		private set
	var userId: String = prefs.getString("user", "").orEmpty()
		private set

	val loggedIn get() = server.isNotEmpty() && token.isNotEmpty()

	fun login(token: String, userId: String) {
		this.token = token
		this.userId = userId
		prefs.edit().putString("token", token).putString("user", userId).apply()
	}

	fun logout() = login("", "")

	val authHeader: String
		get() = buildString {
			append("MediaBrowser Client=\"Siesta\", Device=\"${Build.MODEL.replace("\"", "")}\", ")
			append("DeviceId=\"$deviceId\", Version=\"${BuildConfig.VERSION_NAME}\"")
			if (token.isNotEmpty()) append(", Token=\"$token\"")
		}
}
