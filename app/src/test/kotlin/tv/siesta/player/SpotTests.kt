package tv.siesta.player

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.floats.plusOrMinus
import io.kotest.matchers.shouldBe

class SpotTests : FunSpec({
	val free = .6f
	/** Ancho sobre alto en la pantalla: las fracciones de ancho pasan a ser de la parte libre. */
	fun shape(s: Spot, of: Float = 1f) = s.width * of / s.height

	test("uno angosto conserva tamaño y queda centrado") {
		val s = Spot(.35f, .8f, .3f, .05f)
		val r = s.beside(free)
		(r.width * free) shouldBe (.3f plusOrMinus 1e-4f)
		r.height shouldBe (.05f plusOrMinus 1e-4f)
		r.top shouldBe (.8f plusOrMinus 1e-4f)
		(r.left + r.width / 2) shouldBe (.5f plusOrMinus 1e-4f)
	}

	test("uno ancho se achica parejo y apoya en el mismo borde") {
		val s = Spot(.1f, .8f, .8f, .1f)
		val r = s.beside(free)
		r.width shouldBe (.9f plusOrMinus 1e-4f)
		r.left shouldBe (.05f plusOrMinus 1e-4f)
		shape(r, free) shouldBe (shape(s) plusOrMinus 1e-3f)
		(r.top + r.height) shouldBe (.9f plusOrMinus 1e-4f)
	}

	test("uno corrido a un costado no se sale") {
		val r = Spot(.75f, .1f, .25f, .05f).beside(free)
		(r.left + r.width) shouldBe (1f plusOrMinus 1e-4f)
	}
})
