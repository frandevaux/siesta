package tv.siesta.data

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.ParcelFileDescriptor
import okhttp3.Request
import tv.siesta.BuildConfig
import tv.siesta.R
import tv.siesta.app
import java.io.File
import java.io.FileNotFoundException

/** Entrega las imágenes al inicio de la tele, que no las puede bajar de un servidor local sin HTTPS. */
class Art : ContentProvider() {
	override fun onCreate() = true
	override fun getType(uri: Uri) = "image/jpeg"

	override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
		val context = context ?: throw FileNotFoundException()
		// Lo puede llamar cualquier app: solo se aceptan imágenes, nunca otra dirección del servidor
		val (id, type, tag, mark) = uri.pathSegments.takeIf { it.size == 4 && it.all(SAFE::matches) } ?: throw FileNotFoundException("$uri")
		val ref = ImageRef(id, type, tag)
		val file = file(context, uri)
		if (mode != "r") throw FileNotFoundException("Solo lectura")
		if (!file.exists()) {
			val temp = File.createTempFile("art", null, file.parentFile!!.apply { mkdirs() })
			try {
				context.app.api.http.newCall(Request.Builder().url(context.app.api.image(ref, 640, 360)).build()).execute().use { r ->
					if (!r.isSuccessful) throw FileNotFoundException("El servidor respondió ${r.code}")
					val bitmap = BitmapFactory.decodeStream(r.body!!.byteStream(), null, BitmapFactory.Options().apply { inMutable = true })
						?: throw FileNotFoundException("Imagen inválida")
					if (mark == NEW) label(bitmap, context.getString(R.string.recently_added)) else progress(bitmap, (mark.toIntOrNull() ?: 0) / 100f)
					temp.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }
					bitmap.recycle()
				}
				temp.renameTo(file)
			} catch (e: Exception) {
				throw e as? FileNotFoundException ?: FileNotFoundException(e.message)
			} finally { temp.delete() }
		}
		return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
	}

	// Google TV no muestra el avance ni de qué lista viene cada tarjeta: se dibujan en la imagen

	private fun progress(b: Bitmap, amount: Float) {
		if (amount <= 0) return
		val u = b.width / 100f
		val y = b.height - 5 * u
		val paint = Paint(Paint.ANTI_ALIAS_FLAG)
		Canvas(b).run {
			val top = b.height - 19 * u
			paint.shader = LinearGradient(0f, top, 0f, b.height.toFloat(), intArrayOf(0, 0x40000000, 0xA6000000.toInt()), null, Shader.TileMode.CLAMP)
			drawRect(0f, top, b.width.toFloat(), b.height.toFloat(), paint)
			paint.shader = null
			paint.color = 0x59FFFFFF
			drawRoundRect(5 * u, y, 95 * u, y + 1.8f * u, u, u, paint)
			paint.color = Color.WHITE
			drawRoundRect(5 * u, y, (5 + 90 * amount.coerceIn(.03f, 1f)) * u, y + 1.8f * u, u, u, paint)
		}
	}

	private fun label(b: Bitmap, text: String) {
		val u = b.width / 100f
		val font = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK; textSize = 5.2f * u; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
		val h = 9 * u
		val box = RectF(4 * u, 4 * u, 4 * u + font.measureText(text) + 7 * u, 4 * u + h)
		Canvas(b).run {
			drawRoundRect(box, h / 2, h / 2, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xF2FFFFFF.toInt() })
			drawText(text, box.left + 3.5f * u, box.centerY() - (font.ascent() + font.descent()) / 2, font)
		}
	}

	override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?) = null
	override fun insert(uri: Uri, values: ContentValues?) = null
	override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
	override fun update(uri: Uri, values: ContentValues?, s: String?, a: Array<out String>?) = 0

	companion object {
		private val SAFE = Regex("[A-Za-z0-9-]+")
		private const val NEW = "new"
		private fun file(context: Context, uri: Uri) = context.cacheDir.resolve("art/2-${uri.pathSegments.joinToString("-")}.jpg")

		/** El último tramo dice qué dibujar encima: el cartel de nuevo o el porcentaje visto. */
		fun uri(i: Item, recent: Boolean): Uri? = i.landscape?.let { r ->
			Uri.parse("content://${BuildConfig.APPLICATION_ID}.art/${r.itemId}/${r.type}/${r.tag}/${if (recent) NEW else (i.progress * 100).toInt()}")
		}

		/** Borra las que ya no están publicadas. */
		fun trim(context: Context, keep: List<Uri>) {
			val names = keep.map { file(context, it).name }.toSet()
			context.cacheDir.resolve("art").listFiles()?.filter { it.name.endsWith(".jpg") && it.name !in names }?.forEach { it.delete() }
		}
	}
}
