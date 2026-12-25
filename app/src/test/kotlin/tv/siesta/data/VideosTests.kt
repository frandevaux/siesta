package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe

class VideosTests : FunSpec({
	test("sin bibliotecas de videos no hay pestaña") { videoTab(emptyList()) shouldBe null }

	test("una sola lleva su nombre y muestra solo lo suyo") {
		videoTab(listOf("a" to "Shows en vivo")) shouldBe Library(VIDEOS, "a", "Shows en vivo")
	}

	test("varias van juntas en una pestaña") {
		translate = { _, _ -> "Videos" }
		videoTab(listOf("a" to "Recitales", "b" to "Familia"))!!.let { it.types to it.parent } shouldBe (VIDEOS to null)
	}

	test("artista y evento van en dos renglones") {
		twoLines("Tyler, The Creator - Lollapalooza - Día 2") shouldBe ("Tyler, The Creator" to "Lollapalooza - Día 2")
		twoLines("Cumple de Ana") shouldBe ("Cumple de Ana" to "")
		twoLines("Jay-Z en vivo") shouldBe ("Jay-Z en vivo" to "")
		twoLines(" - raro") shouldBe (" - raro" to "")
	}
})
