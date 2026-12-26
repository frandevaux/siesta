package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.shouldBe

class ServersTests : FunSpec({
	val net = "192.168.1."

	test("completa la red y el puerto") {
		candidates("40", net) shouldBe listOf("http://192.168.1.40:8096", "http://192.168.1.40")
		candidates("192.168.1.40", net) shouldBe listOf("http://192.168.1.40:8096", "http://192.168.1.40")
		candidates("10.0.0.2/jellyfin/", net) shouldBe listOf("http://10.0.0.2:8096/jellyfin", "http://10.0.0.2/jellyfin")
	}
	test("respeta lo que se escribió completo") {
		candidates(" https://tele.example.com/ ", net) shouldBe listOf("https://tele.example.com")
		candidates("192.168.1.40:8920", net) shouldBe listOf("http://192.168.1.40:8920", "https://192.168.1.40:8920")
	}
	test("con un nombre prueba primero la conexión segura") {
		candidates("tele.example.com", net) shouldBe listOf("https://tele.example.com", "http://tele.example.com", "http://tele.example.com:8096")
	}
	test("sin conocer la red, un número no se completa") {
		candidates("40", null).first() shouldBe "https://40"
		candidates("300", net).first() shouldBe "https://300"
		candidates("  ", net) shouldBe emptyList()
	}
	test("sin Dolby Vision se piden convertidos solo los que no tienen una imagen común de base") {
		rangeTypes(dolbyVision = false, enhancementLayer = false) shouldNotContain "DOVI"
		rangeTypes(dolbyVision = false, enhancementLayer = false) shouldContain "DOVIWithHDR10"
		rangeTypes(dolbyVision = true, enhancementLayer = false) shouldContain "DOVI"
	}
})
