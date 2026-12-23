package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import org.json.JSONObject

class TvHomeTests : FunSpec({
	fun item(id: String, ms: Long = 0) = parseItem(JSONObject().put("Id", id).put("Type", "Movie").put("Name", id)
		.put("UserData", JSONObject().put("PlaybackPositionTicks", ms * TICKS_PER_MS)))

	test("publica lo nuevo, borra lo que ya no está y actualiza solo lo que avanzó") {
		val old = listOf(Published(1, "a", 100), Published(2, "b", 200), Published(3, "c", 300))
		val plan = planWatchNext(old, listOf(item("d"), item("a", 100), item("b", 250)))
		plan.delete shouldBe listOf(3L)
		plan.insert.map { it.id } shouldBe listOf("d")
		plan.update.map { it.first to it.second.id } shouldBe listOf(2L to "b")
	}
	test("borra los repetidos y vacía todo al cerrar sesión") {
		planWatchNext(listOf(Published(1, "a", 0), Published(2, "a", 0)), listOf(item("a"))).delete shouldBe listOf(1L)
		planWatchNext(listOf(Published(1, "a", 0)), emptyList()).delete shouldBe listOf(1L)
	}
	test("lo que el usuario sacó vuelve solo si lo siguió mirando") {
		val hidden = listOf(Published(1, "a", 100, visible = false))
		planWatchNext(hidden, listOf(item("a", 100))).run { delete.isEmpty() && insert.isEmpty() && update.isEmpty() } shouldBe true
		planWatchNext(hidden, listOf(item("a", 150))).run { delete to insert.map { it.id } } shouldBe (listOf(1L) to listOf("a"))
	}
	test("lo nuevo va después de lo empezado y sin repetirlo") {
		val cards = homeCards(listOf(item("a", 100), item("b")), listOf(item("c"), item("a"), item("d")))
		cards.map { it.key } shouldBe listOf("a", "b", "new:c", "new:d")
		homeCards(emptyList(), emptyList()) shouldBe emptyList()
	}
	test("lo último mezclado va primero y no se repite") {
		recent(listOf("a", "b", "c"), "c") shouldBe listOf("c", "a", "b")
		recent(emptyList(), "a") shouldBe listOf("a")
		recent((1..12).map { "$it" }, "x").size shouldBe 12
	}
})
