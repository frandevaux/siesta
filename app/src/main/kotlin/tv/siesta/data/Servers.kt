package tv.siesta.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.concurrent.TimeUnit

const val PORT = 8096

data class Server(val url: String, val name: String) {
	/** Como se escribe a mano. */
	val address get() = url.removePrefix("http://")
}

private val IP = Regex("""\d{1,3}(\.\d{1,3}){3}""")

/**
 * Direcciones para probar según lo escrito, de la más a la menos probable: el puerto y el protocolo se pueden omitir,
 * y con el final de la IP alcanza si se conoce la red de la tele ([prefix], como "192.168.1.").
 */
fun candidates(typed: String, prefix: String?): List<String> {
	val text = typed.trim().trimEnd('/')
	if (text.isEmpty()) return emptyList()
	if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(text)) return listOf(text)
	val host = text.substringBefore('/')
	val path = text.removePrefix(host)
	if (':' in host) return listOf("http://$text", "https://$text")
	if (prefix != null && host.toIntOrNull() in 1..254) return listOf("http://$prefix$host:$PORT$path", "http://$prefix$host$path")
	if (IP.matches(host)) return listOf("http://$host:$PORT$path", "http://$text")
	return listOf("https://$text", "http://$text", "http://$host:$PORT$path")
}

/** Busca servidores de Jellyfin en la red de la tele. */
class ServerFinder(client: OkHttpClient) {
	private val http = client.newBuilder().connectTimeout(1, TimeUnit.SECONDS).readTimeout(3, TimeUnit.SECONDS).build()

	private fun network() = runCatching {
		NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }.flatMap { it.interfaceAddresses }
			.filter { it.address is Inet4Address && it.address.isSiteLocalAddress }
	}.getOrDefault(emptyList())

	/** Los tres primeros números de la IP de la tele, con el punto final. */
	suspend fun prefix(): String? = withContext(Dispatchers.IO) { network().firstOrNull()?.address?.hostAddress?.substringBeforeLast('.')?.plus(".") }

	/**
	 * Pregunta por difusión y, a la vez, a cada dirección por el puerto de siempre: en Docker la difusión no suele
	 * llegar, y con otro puerto solo sirve la difusión. [found] puede recibir dos veces el mismo servidor.
	 */
	suspend fun search(found: suspend (Server) -> Unit) = coroutineScope {
		launch(Dispatchers.IO) { for (urls in broadcast()) urls.firstNotNullOfOrNull(::ask)?.let { withContext(Dispatchers.Main) { found(it) } } }
		val prefix = prefix() ?: return@coroutineScope
		val few = Semaphore(32)
		(1..254).map { n ->
			async(Dispatchers.IO) { few.withPermit { ask("http://$prefix$n:$PORT") }?.let { withContext(Dispatchers.Main) { found(it) } } }
		}.awaitAll()
		Unit
	}

	private fun ask(url: String): Server? = runCatching {
		http.newCall(Request.Builder().url("$url/System/Info/Public").build()).execute().use {
			val info = JSONObject(it.body!!.string())
			info.getString("Id")
			Server(url, info.optString("ServerName"))
		}
	}.getOrNull()

	/** Por cada respuesta, las direcciones a probar: la que declara el servidor puede ser interna y no servir acá. */
	private fun broadcast(): List<List<String>> {
		val replies = ArrayList<List<String>>()
		runCatching {
			DatagramSocket().use { socket ->
				socket.broadcast = true
				socket.soTimeout = 1500
				val question = "who is JellyfinServer?".toByteArray()
				for (to in network().mapNotNull { it.broadcast } + InetAddress.getByName("255.255.255.255"))
					runCatching { socket.send(DatagramPacket(question, question.size, to, 7359)) }
				val reply = DatagramPacket(ByteArray(4096), 4096)
				// Termina cuando pasa un rato sin respuestas nuevas
				repeat(20) {
					reply.length = 4096
					socket.receive(reply)
					val declared = runCatching { JSONObject(String(reply.data, 0, reply.length)).optString("Address").trimEnd('/') }.getOrDefault("")
					replies += listOf(declared, "http://${reply.address.hostAddress}:$PORT").filter { it.startsWith("http") }
				}
			}
		}
		return replies
	}
}
