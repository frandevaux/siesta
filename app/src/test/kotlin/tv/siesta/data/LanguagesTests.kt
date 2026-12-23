package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe

class LanguagesTests : FunSpec({
	class T(override val language: String?, override val title: String, override val forced: Boolean = false) : Spoken
	fun pick(wanted: String?, vararg t: T) = t.toList().inLanguage(wanted)?.title

	test("reconoce el mismo idioma en dos y tres letras") {
		sameLanguage("spa", "es") shouldBe true
		sameLanguage("es-MX", "es") shouldBe true
		sameLanguage("eng", "es") shouldBe false
		sameLanguage(null, "es") shouldBe false
		sameLanguage("", "") shouldBe false
	}
	test("distingue el español latino por código o por título") {
		for (t in listOf("Latino - Dolby Digital 5.1", "Español (Latinoamérica)", "Spanish (Latin America)", "LATAM", "Español LA", "Español México")) spokenLanguage("spa", t) shouldBe LATIN
		for (l in listOf("es-419", "es-MX", "es_AR")) spokenLanguage(l, "Español") shouldBe LATIN
		for (t in listOf("Castellano", "Español (España)", "European Spanish")) spokenLanguage("spa", t) shouldBe CASTILIAN
		spokenLanguage("es-ES", "Español") shouldBe CASTILIAN
		spokenLanguage("spa", "Comentarios de la película") shouldBe "es"
		spokenLanguage("und", "Latino") shouldBe LATIN
		spokenLanguage("lat", "Latino") shouldBe LATIN
		spokenLanguage("eng", "Latino") shouldBe "eng"
		spokenLanguage(null, "Pista 1") shouldBe null
	}
	test("prefiere el latino y si no está usa otro español") {
		val en = T("eng", "English"); val es = T("spa", "Castellano"); val la = T("spa", "Latino"); val any = T("spa", "Español")
		pick(LATIN, en, es, any, la) shouldBe "Latino"
		pick(LATIN, en, es, any) shouldBe "Español"
		pick(LATIN, en, es) shouldBe "Castellano"
		pick(LATIN, en) shouldBe null
		pick(CASTILIAN, la, any, es) shouldBe "Castellano"
		pick("es", en, es, la) shouldBe "Castellano"
		pick("en", la, en) shouldBe "English"
		pick("", la) shouldBe null
		pick(null, la) shouldBe null
	}
	test("las pistas completas van antes que las forzadas y las comentadas") {
		pick(LATIN, T("spa", "Latino", forced = true), T("spa", "Español")) shouldBe "Español"
		pick(LATIN, T("spa", "Latino forzados"), T("spa", "Latino completos")) shouldBe "Latino completos"
		pick(LATIN, T("spa", "Comentarios latino"), T("spa", "Latino")) shouldBe "Latino"
		pick(LATIN, T("spa", "Latino", forced = true)) shouldBe "Latino"
	}
})
