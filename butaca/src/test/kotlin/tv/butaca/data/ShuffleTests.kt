package tv.butaca.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldContainExactlyInAnyOrder
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import kotlin.random.Random

class ShuffleTests : FunSpec({
	test("no pierde ni repite elementos") {
		repeat(200) { reshuffle((1..30).toList(), 5, Random(it)) shouldContainExactlyInAnyOrder (1..30).toList() }
	}
	test("la vuelta nueva no empieza con lo último reproducido") {
		repeat(500) { reshuffle(listOf(1, 2, 3), 2, Random(it)).first() shouldNotBe 2 }
	}
	test("un solo elemento se puede repetir y la lista vacía no falla") {
		reshuffle(listOf(1), 1) shouldBe listOf(1)
		reshuffle(emptyList<Int>()) shouldBe emptyList()
	}
})
