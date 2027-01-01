package tv.siesta.player

import androidx.media3.common.C
import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe

class HlsTests : FunSpec({
	// La lista decía 4362 s y el trozo traía la imagen de 4353,93 s, con los 10 s que suma el TS
	test("un trozo que empieza antes de lo anunciado") { aheadUs(4_362_000_000 - 4_363_930_000, ts = true) shouldBe 8_070_000 }
	test("un trozo en su lugar no corre nada") {
		aheadUs(-10_000_000, ts = true) shouldBe 0
		aheadUs(0, ts = false) shouldBe 0
	}
	test("un trozo que empieza después") { aheadUs(-4_000_000, ts = false) shouldBe -4_000_000 }
	test("sin ningún trozo leído no se sabe") { aheadUs(C.TIME_UNSET, ts = true) shouldBe null }
})
