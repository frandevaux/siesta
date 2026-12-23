package tv.butaca.data

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import okhttp3.Request
import tv.butaca.BuildConfig
import tv.butaca.app
import java.io.File
import java.io.FileNotFoundException

/** Entrega las imágenes al inicio de la tele, que no las puede bajar de un servidor local sin HTTPS. */
class Art : ContentProvider() {
	override fun onCreate() = true
	override fun getType(uri: Uri) = "image/jpeg"

	override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
		val context = context ?: throw FileNotFoundException()
		// Lo puede llamar cualquier app: solo se aceptan imágenes, nunca otra dirección del servidor
		val (id, type, tag) = uri.pathSegments.takeIf { it.size == 3 && it.all(SAFE::matches) } ?: throw FileNotFoundException("$uri")
		val ref = ImageRef(id, type, tag)
		val file = file(context, ref)
		if (mode != "r") throw FileNotFoundException("Solo lectura")
		if (!file.exists()) {
			val temp = File.createTempFile("art", null, file.parentFile!!.apply { mkdirs() })
			try {
				context.app.api.http.newCall(Request.Builder().url(context.app.api.image(ref, 640, 360)).build()).execute().use { r ->
					if (!r.isSuccessful) throw FileNotFoundException("El servidor respondió ${r.code}")
					temp.outputStream().use { out -> r.body!!.byteStream().copyTo(out) }
				}
				temp.renameTo(file)
			} catch (e: Exception) {
				throw e as? FileNotFoundException ?: FileNotFoundException(e.message)
			} finally { temp.delete() }
		}
		return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
	}

	override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?) = null
	override fun insert(uri: Uri, values: ContentValues?) = null
	override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
	override fun update(uri: Uri, values: ContentValues?, s: String?, a: Array<out String>?) = 0

	companion object {
		private val SAFE = Regex("[A-Za-z0-9-]+")
		private fun file(context: Context, r: ImageRef) = context.cacheDir.resolve("art/${r.itemId}-${r.type}-${r.tag}.jpg")
		fun uri(r: ImageRef): Uri = Uri.parse("content://${BuildConfig.APPLICATION_ID}.art/${r.itemId}/${r.type}/${r.tag}")

		/** Borra las que ya no están publicadas. */
		fun trim(context: Context, keep: List<ImageRef>) {
			val names = keep.map { file(context, it).name }.toSet()
			context.cacheDir.resolve("art").listFiles()?.filter { it.name.endsWith(".jpg") && it.name !in names }?.forEach { it.delete() }
		}
	}
}
