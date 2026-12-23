package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import org.json.JSONObject
import tv.siesta.ui.startOf

class SeasonsTests : FunSpec({
	fun episode(season: Int, n: Int, played: Boolean = false) = parseItem(JSONObject(
		"""{"Id":"$season-$n","Name":"$n","Type":"Episode","ParentIndexNumber":$season,"IndexNumber":$n,"UserData":{"Played":$played}}"""))
	val all = listOf(episode(1, 1, true), episode(1, 2), episode(2, 1, true), episode(2, 2), episode(2, 3), episode(3, 1, true))

	test("la serie se abre en el próximo episodio") {
		startOf(all, all[1], null) shouldBe 1
		startOf(all, null, null) shouldBe 0
	}
	test("una temporada se abre en su primer episodio sin ver") {
		startOf(all, all[1], 2) shouldBe 3
		startOf(all, all[4], 2) shouldBe 4
		startOf(all, all[1], 3) shouldBe 5
		startOf(all, all[1], 9) shouldBe 1
	}
	test("la tarjeta de una temporada dice de qué serie es y usa su póster si no tiene") {
		val season = parseItem(JSONObject("""{"Id":"t","Name":"Season 4","Type":"Season","IndexNumber":4,"SeriesId":"s","SeriesName":"Lost","SeriesPrimaryImageTag":"p"}"""))
		translate = { _, args -> "T${args[0]}" }
		season.label shouldBe "T4 · Lost"
		season.poster shouldBe ImageRef("s", "Primary", "p")
	}
})
