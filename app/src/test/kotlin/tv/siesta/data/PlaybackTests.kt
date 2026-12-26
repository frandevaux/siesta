package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import org.json.JSONArray
import org.json.JSONObject

class PlaybackTests : FunSpec({
	/** Como el servidor real: un archivo que no existe no devuelve nada, y sin decir cuál es se ignoran las pistas pedidas. */
	class Server(val file: String?) {
		val asked = mutableListOf<String?>()
		fun ask(source: String?, subtitle: Int): JSONObject {
			asked += source
			if (file == null || source != null && source != file) return JSONObject().put("MediaSources", JSONArray()).put("ErrorCode", "NoCompatibleStream")
			return JSONObject().put("MediaSources", JSONArray().put(JSONObject().put("Id", file).put("Subtitle", if (source == null) 5 else subtitle)))
		}
	}
	fun JSONObject.subtitle() = getJSONArray("MediaSources").getJSONObject(0).getInt("Subtitle")

	test("respeta las pistas pedidas con un solo pedido") {
		val server = Server("titulo")
		askFile("titulo") { server.ask(it, -1) }.subtitle() shouldBe -1
		server.asked shouldBe listOf("titulo")
	}

	test("si el archivo tiene otro id, lo averigua y respeta las pistas") {
		val server = Server("archivo")
		askFile("titulo") { server.ask(it, 3) }.subtitle() shouldBe 3
		server.asked shouldBe listOf("titulo", null, "archivo")
	}

	test("sin archivos devuelve el error del servidor") {
		val server = Server(null)
		askFile("titulo") { server.ask(it, -1) }.getString("ErrorCode") shouldBe "NoCompatibleStream"
		server.asked shouldBe listOf("titulo", null)
	}

	test("las listas de audio entran en lo que acepta el servidor") {
		for ((_, audio) in HLS_AUDIO) Regex("""[a-zA-Z0-9\-._,|]{0,40}""").matches(audio) shouldBe true
	}
})
