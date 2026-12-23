package tv.butaca.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe

class PrefsTests : FunSpec({
	val rates = listOf(59.94f, 60f, 50f, 29.97f, 30f, 25f, 23.976f, 24f)
	val modes = rates.mapIndexed { i, r -> DisplayRate(i, 3840, 2160, r) } + rates.mapIndexed { i, r -> DisplayRate(20 + i, 1920, 1080, r) }
	fun best(fps: Float) = bestRate(modes, modes[0], fps)

	test("elige la frecuencia del video sin cambiar la resolución") {
		best(23.976f) shouldBe modes[6]
		best(24f) shouldBe modes[7]
		best(25f) shouldBe modes[5]
		best(29.97f) shouldBe modes[3]
		best(59.94f) shouldBe modes[0]
	}
	test("sin datos o sin un modo adecuado no cambia nada") {
		best(0f) shouldBe null
		best(17f) shouldBe null
	}
	test("reconoce el mismo idioma en dos y tres letras") {
		sameLanguage("spa", "es") shouldBe true
		sameLanguage("es-MX", "es") shouldBe true
		sameLanguage("eng", "es") shouldBe false
		sameLanguage(null, "es") shouldBe false
		sameLanguage("", "") shouldBe false
	}
})
