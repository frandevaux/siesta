package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/** Vale para cualquier idioma que se agregue en res/values-xx. */
class TextsTests : FunSpec({
	fun read(file: File): Map<String, String> {
		val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file).getElementsByTagName("string")
		return (0 until nodes.length).map { nodes.item(it) }.filter { it.attributes.getNamedItem("translatable") == null }
			.associate { it.attributes.getNamedItem("name").nodeValue to it.textContent }
	}
	fun slots(text: String) = Regex("""%\d\$[ds]""").findAll(text).map { it.value }.toList().sorted()
	val res = File("src/main/res")
	val english = read(File(res, "values/strings.xml"))

	for (file in res.listFiles()!!.map { File(it, "strings.xml") }.filter { it.exists() && it.parentFile.name != "values" }) {
		test("${file.parentFile.name} tiene los mismos textos y datos que el inglés") {
			val other = read(file)
			(english.keys - other.keys).shouldBeEmpty()
			(other.keys - english.keys).shouldBeEmpty()
			for ((key, text) in english) (key to slots(other.getValue(key))) shouldBe (key to slots(text))
		}
	}
})
