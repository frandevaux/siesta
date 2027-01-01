package tv.siesta.data

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import org.json.JSONObject

class UpdatesTests : FunSpec({
	test("compara versiones número por número") {
		isNewer("v0.9.0", "0.8.0") shouldBe true
		isNewer("0.10.0", "0.9.5") shouldBe true
		isNewer("0.8.0.1", "0.8.0") shouldBe true
		isNewer("v0.8.0", "0.8.0") shouldBe false
		isNewer("0.8", "0.8.0") shouldBe false
		isNewer("0.8.0", "0.9.0") shouldBe false
	}

	val release = JSONObject("""{"tag_name":"v0.9.0","assets":[
		{"name":"siesta-arm64.apk","size":7,"digest":"sha256:aa","browser_download_url":"https://x/64"},
		{"name":"siesta-arm32.apk","size":5,"digest":"sha256:bb","browser_download_url":"https://x/32"},
		{"name":"siesta-lg.ipk","size":1,"digest":null,"browser_download_url":"https://x/lg"}]}""")

	test("elige el archivo del mismo tipo que el instalado") {
		updateIn(release, "0.8.0", "siesta-arm32.apk") shouldBe Update("0.9.0", "https://x/32", 5, "bb")
	}
	test("nada si ya está al día, si falta el archivo o si no se puede verificar") {
		updateIn(release, "0.9.0", "siesta-arm32.apk") shouldBe null
		updateIn(release, "0.8.0", "otro.apk") shouldBe null
		updateIn(release, "0.8.0", "siesta-lg.ipk") shouldBe null
	}
})
