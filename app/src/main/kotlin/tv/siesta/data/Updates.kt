package tv.siesta.data

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Process
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import tv.siesta.R
import java.io.IOException
import java.security.MessageDigest
import kotlin.coroutines.coroutineContext
import kotlin.coroutines.resume

private const val LATEST = "https://api.github.com/repos/frandevaux/siesta/releases/latest"

/** Un APK publicado. [sha256] lo calcula GitHub al subirlo. */
data class Update(val version: String, val url: String, val size: Long, val sha256: String)

/** Si [other] es posterior a [current]. Compara número por número: 0.10 va después de 0.9. */
fun isNewer(other: String, current: String): Boolean {
	fun parts(v: String) = v.removePrefix("v").substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
	val (a, b) = parts(other) to parts(current)
	for (i in 0 until maxOf(a.size, b.size)) {
		val d = a.getOrElse(i) { 0 }.compareTo(b.getOrElse(i) { 0 })
		if (d != 0) return d > 0
	}
	return false
}

/** La versión publicada en [release] si es posterior a [current] y trae el archivo [file]. */
fun updateIn(release: JSONObject, current: String, file: String): Update? {
	val version = release.getString("tag_name").removePrefix("v")
	if (!isNewer(version, current)) return null
	val apk = release.optJSONArray("assets").objects().firstOrNull { it.optString("name") == file } ?: return null
	val sha = apk.optString("digest").takeIf { it.startsWith("sha256:") } ?: return null
	return Update(version, apk.getString("browser_download_url"), apk.getLong("size"), sha.removePrefix("sha256:"))
}

/** Busca e instala versiones nuevas desde GitHub. Solo se conecta cuando se lo piden. */
class Updates(private val context: Context, private val http: OkHttpClient) {
	suspend fun find(current: String): Update? = withContext(Dispatchers.IO) {
		http.newCall(Request.Builder().url(LATEST).header("Accept", "application/vnd.github+json").build()).execute().use {
			if (!it.isSuccessful) throw IOException(tr(R.string.update_answered, it.code))
			// El mismo tipo de APK que ya está instalado
			updateIn(JSONObject(it.body!!.string()), current, if (Process.is64Bit()) "siesta-arm64.apk" else "siesta-arm32.apk")
		}
	}

	/** Baja el APK directo al instalador de Android y pide confirmación. Devuelve false si se canceló. Si sale bien, Android cierra la app. */
	suspend fun install(update: Update, progress: (Int) -> Unit): Boolean {
		val installer = context.packageManager.packageInstaller
		// Lo que haya quedado de un intento anterior
		for (s in installer.mySessions) runCatching { installer.abandonSession(s.sessionId) }
		val id = withContext(Dispatchers.IO) {
			installer.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
				setAppPackageName(context.packageName)
				setSize(update.size)
			})
		}
		try {
			installer.openSession(id).use { session ->
				download(update, session, progress)
				return confirm(session, id)
			}
		} catch (e: Throwable) {
			runCatching { installer.abandonSession(id) }
			throw e
		}
	}

	private suspend fun download(update: Update, session: PackageInstaller.Session, progress: (Int) -> Unit) = withContext(Dispatchers.IO) {
		val digest = MessageDigest.getInstance("SHA-256")
		http.newCall(Request.Builder().url(update.url).build()).execute().use { answer ->
			if (!answer.isSuccessful) throw IOException(tr(R.string.update_answered, answer.code))
			session.openWrite("siesta.apk", 0, update.size).use { out ->
				val input = answer.body!!.byteStream()
				val buffer = ByteArray(64 * 1024)
				var done = 0L
				var shown = -1
				while (true) {
					coroutineContext.ensureActive()
					val n = input.read(buffer)
					if (n < 0) break
					digest.update(buffer, 0, n)
					out.write(buffer, 0, n)
					done += n
					val percent = (done * 100 / update.size).toInt().coerceAtMost(100)
					if (percent != shown) { shown = percent; withContext(Dispatchers.Main) { progress(percent) } }
				}
				session.fsync(out)
			}
		}
		if (digest.digest().joinToString("") { "%02x".format(it) } != update.sha256) throw IOException(tr(R.string.update_damaged))
	}

	private suspend fun confirm(session: PackageInstaller.Session, id: Int): Boolean {
		val action = "${context.packageName}.INSTALLED"
		var receiver: BroadcastReceiver? = null
		try {
			val (status, message) = suspendCancellableCoroutine { wait ->
				receiver = object : BroadcastReceiver() {
					override fun onReceive(c: Context, i: Intent) {
						if (i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != id) return
						val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
						if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) {
							if (wait.isActive) wait.resume(status to i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
							return
						}
						// La pregunta del sistema, que también ofrece dar el permiso si falta
						val ask = IntentCompat.getParcelableExtra(i, Intent.EXTRA_INTENT, Intent::class.java)
						runCatching { context.startActivity(ask!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
							.onFailure { if (wait.isActive) wait.resume(PackageInstaller.STATUS_FAILURE_BLOCKED to null) }
					}
				}
				ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
				val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
				session.commit(PendingIntent.getBroadcast(context, id, Intent(action).setPackage(context.packageName), flags).intentSender)
			}
			return when (status) {
				PackageInstaller.STATUS_SUCCESS -> true
				PackageInstaller.STATUS_FAILURE_ABORTED -> false
				PackageInstaller.STATUS_FAILURE_BLOCKED -> throw IOException(tr(R.string.not_allowed))
				PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> throw IOException(tr(R.string.update_other_key))
				PackageInstaller.STATUS_FAILURE_STORAGE -> throw IOException(tr(R.string.update_no_space))
				else -> throw IOException(message ?: status.toString())
			}
		} finally {
			receiver?.let { runCatching { context.unregisterReceiver(it) } }
		}
	}
}
