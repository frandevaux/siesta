package tv.siesta.data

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
	test("el carrusel elige primero lo que no se mostró y después lo más viejo") {
		fun title(id: String, backdrop: Boolean = true) = parseItem(org.json.JSONObject("""{"Id":"$id","Name":"$id","Type":"Movie"${if (backdrop) ""","BackdropImageTags":["t"]""" else ""}}"""))
		val all = ('a'..'j').map { title("$it") }
		pickFeatured(all, listOf("a", "b", "c"), emptySet()).map { it.id } shouldBe listOf("d", "e", "f", "g", "h", "i")
		pickFeatured(all.take(7), listOf("a", "b", "c", "d"), emptySet()).map { it.id } shouldBe listOf("e", "f", "g", "d", "c", "b")
		pickFeatured(all.take(3) + title("z", false), emptyList(), setOf("b")).map { it.id } shouldBe listOf("a", "c")
		pickFeatured(all, listOf("a"), setOf("b"), 20).map { it.id } shouldBe listOf("c", "d", "e", "f", "g", "h", "i", "j", "a")
	}
	test("alterna películas y series mientras haya de las dos") {
		alternate(listOf(1, 2, 3, 4), listOf(10, 20)) shouldBe listOf(1, 10, 2, 20, 3, 4)
		alternate(emptyList(), listOf(10)) shouldBe listOf(10)
		fun title(id: String, type: String) = parseItem(org.json.JSONObject("""{"Id":"$id","Name":"$id","Type":"$type","BackdropImageTags":["t"]}"""))
		val all = listOf("a", "b", "c", "d").map { title(it, "Movie") } + listOf("s", "t", "u").map { title(it, "Series") }
		// Ni lo que se saltea ni lo ya mostrado cortan la alternancia
		pickFeatured(all, listOf("b"), setOf("s")).map { it.id } shouldBe listOf("a", "t", "c", "u", "d", "b")
		// Con todas las series ya mostradas, vuelven desde la más vieja en vez de desaparecer
		pickFeatured(all, listOf("s", "t", "u"), emptySet()).map { it.id } shouldBe listOf("a", "u", "b", "t", "c", "s")
	}
	test("con pocos títulos, el carrusel arranca cada vez con uno distinto") {
		val all = ('a'..'f').map { parseItem(org.json.JSONObject("""{"Id":"$it","Name":"$it","Type":"Movie","BackdropImageTags":["t"]}""")) }
		var seen = emptyList<String>()
		List(6) { pickFeatured(all, seen, emptySet()).map { it.id }.also { seen = markSeen(seen, it) }.first() } shouldBe listOf("a", "b", "c", "d", "e", "f")
		markSeen(List(300) { "x$it" }, listOf("a", "b")).size shouldBe 300
	}

	test("el orden guardado vuelve; si no hay o ya no existe, por nombre") {
		for (s in Sort.entries) sortNamed(s.name) shouldBe s
		sortNamed(null) shouldBe Sort.NAME
		sortNamed("OTRO") shouldBe Sort.NAME
	}
})
