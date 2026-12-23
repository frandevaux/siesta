package tv.siesta.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.util.LruCache
import android.view.View
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import tv.siesta.app
import tv.siesta.data.ImageRef

/**
 * Fondo a pantalla completa, único para toda la app. Cada imagen se prepara fuera del hilo principal en
 * versiones con los degradados ya incluidos (nítida y desenfocada), así en reposo se dibuja una sola capa.
 * Una tercera, chica, es lo que se ve a través de los botones.
 */
class Backdrop(context: Context, private val scope: CoroutineScope) : View(context) {
	private class Art(val sharp: Bitmap, val blurred: Bitmap, glass: Bitmap) {
		private val overSharp = BitmapShader(glass, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
		private val overBlurred = BitmapShader(blurred, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
		fun glass(blurred: Boolean) = if (blurred) overBlurred else overSharp
	}
	private class Layer(val bitmap: Bitmap?, val glass: BitmapShader?) { var alpha = 0f }

	private val cache = LruCache<ImageRef, Art>(2)
	private val layers = ArrayList<Layer>(3).apply { add(Layer(null, null).also { it.alpha = 1f }) }
	private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
	private val dst = Rect()
	private val fade = Spring(1f, 9f, .01f) { v -> layers.last().alpha = v.coerceIn(0f, 1f); invalidate(); overlays.forEach(View::invalidate) }
	private var ref: ImageRef? = null
	private var art: Art? = null
	private var blurred = false
	private var job: Job? = null
	private val glassPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
	private val glassMatrix = Matrix()
	private val location = IntArray(2)
	/** Botones que muestran el fondo a través: se redibujan mientras cambia. */
	val overlays = HashSet<View>()

	init { fade.onRest = { while (layers.size > 1) layers.removeAt(0) } }

	fun show(next: ImageRef?, blur: Boolean) {
		blurred = blur
		if (next == ref) return present()
		ref = next
		job?.cancel()
		if (next == null) { art = null; return present() }
		cache[next]?.let { art = it; return present() }
		job = scope.launch {
			val made = load(next) ?: return@launch
			cache.put(next, made)
			art = made
			present()
		}
	}

	fun blur(on: Boolean) { if (on != blurred) { blurred = on; present() } }

	private fun present() {
		val bitmap = art?.let { if (blurred) it.blurred else it.sharp }
		if (layers.last().bitmap === bitmap) return
		// Nunca más de dos capas a la vez: el costo por cuadro queda acotado
		if (layers.size > 1) {
			if (layers.last().alpha < .5f) layers.removeAt(layers.lastIndex) else layers.removeAt(0)
			layers.last().alpha = 1f
			if (layers.last().bitmap === bitmap) { fade.snap(1f); return }
		}
		layers.add(Layer(bitmap, art?.glass(blurred)))
		fade.snap(0f)
		fade.to(1f)
	}

	override fun onDraw(canvas: Canvas) {
		dst.set(0, 0, width, height)
		for ((i, layer) in layers.withIndex()) {
			val a = if (i == 0) 255 else (layer.alpha * 255).toInt()
			val bitmap = layer.bitmap
			if (bitmap == null) canvas.drawColor(a shl 24)
			else { paint.alpha = a; canvas.drawBitmap(bitmap, null, dst, paint) }
		}
	}

	override fun hasOverlappingRendering() = false

	/** Pinta en [box] el fondo desenfocado que queda detrás de [view]. */
	fun drawGlass(canvas: Canvas, view: View, box: RectF, radius: Float) {
		view.getLocationInWindow(location)
		glassMatrix.setScale(width / SW.toFloat(), height / SH.toFloat())
		glassMatrix.postTranslate(-location[0].toFloat(), -location[1].toFloat())
		for ((i, layer) in layers.withIndex()) {
			val shader = layer.glass ?: continue
			shader.setLocalMatrix(glassMatrix)
			glassPaint.shader = shader
			glassPaint.alpha = if (i == 0) 255 else (layer.alpha * 255).toInt()
			canvas.drawRoundRect(box, radius, radius, glassPaint)
		}
	}

	private suspend fun load(ref: ImageRef): Art? = withContext(Dispatchers.Default) {
		val app = context.app
		val result = app.images.execute(
			ImageRequest.Builder(context).data(app.api.image(ref, W, H)).allowHardware(false)
				.memoryCachePolicy(coil3.request.CachePolicy.DISABLED).build()
		) as? SuccessResult ?: return@withContext null
		val source = result.image.toBitmap()
		val sharp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
		sharp.setHasAlpha(false)
		val c = Canvas(sharp)
		drawCropped(c, source, W, H)
		val p = Paint(Paint.DITHER_FLAG)
		p.shader = ease(0f, 0f, W * .85f, 0f, 0f, .88f)
		c.drawRect(0f, 0f, W.toFloat(), H.toFloat(), p)
		p.shader = ease(0f, H.toFloat(), 0f, H * .3f, 0f, .95f)
		c.drawRect(0f, 0f, W.toFloat(), H.toFloat(), p)
		val small = shrink(source)
		p.shader = ease(0f, 0f, 0f, H * .26f, 0f, topShade(small))
		c.drawRect(0f, 0f, W.toFloat(), H.toFloat(), p)

		val soft = small.also { blur(it, 9, 42) }
		val glass = shrink(sharp).also { blur(it, 3, 125) }
		Art(upload(sharp), upload(soft), upload(glass))
	}

	private fun shrink(source: Bitmap): Bitmap {
		var small = source
		while (small.width > SW * 2) small = Bitmap.createScaledBitmap(small, small.width / 2, small.height / 2, true)
		return Bitmap.createBitmap(SW, SH, Bitmap.Config.ARGB_8888).also { it.setHasAlpha(false); drawCropped(Canvas(it), small, SW, SH) }
	}

	/** Cuánto oscurecer arriba para que se lean las pestañas: casi nada en una imagen oscura, bastante en un cielo blanco. */
	private fun topShade(small: Bitmap): Float {
		// La zona de las pestañas, en la versión chica
		val (w, h) = 116 to 10
		val px = IntArray(w * h).also { small.getPixels(it, 0, w, (SW - w) / 2, 3, w, h) }
		val light = px.map { ((it shr 16 and 255) * .3f + (it shr 8 and 255) * .59f + (it and 255) * .11f) / 255 }.sorted()[px.size * 9 / 10]
		// A la altura del texto la curva ya bajó al 80 %
		return ((1 - .36f / light.coerceAtLeast(.01f)) / .8f).coerceIn(.2f, .85f)
	}

	/** Degradado con curva suave: uno lineal deja una línea visible donde termina. */
	private fun ease(x0: Float, y0: Float, x1: Float, y1: Float, end: Float, start: Float): LinearGradient {
		val n = 12
		val stops = FloatArray(n + 1) { it / n.toFloat() }
		val colors = IntArray(n + 1) { i -> val t = stops[i]; val k = 1 - t * t * (3 - 2 * t); ((end + (start - end) * k) * 255).toInt() shl 24 }
		return LinearGradient(x0, y0, x1, y1, colors, stops, Shader.TileMode.CLAMP)
	}

	private fun drawCropped(c: Canvas, b: Bitmap, w: Int, h: Int) {
		val s = maxOf(w.toFloat() / b.width, h.toFloat() / b.height)
		val bw = b.width * s
		val bh = b.height * s
		c.translate((w - bw) / 2, (h - bh) / 2)
		c.scale(s, s)
		c.drawBitmap(b, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG))
		c.setMatrix(null)
	}

	/** En memoria de la GPU: no se copia al dibujar ni ocupa lugar del lado de Java. */
	private fun upload(b: Bitmap): Bitmap = b.copy(Bitmap.Config.HARDWARE, false)?.also { b.recycle() } ?: b

	/** [light] es el brillo final, en porcentaje. */
	private fun blur(b: Bitmap, r: Int, light: Int) {
		var a = IntArray(SW * SH)
		var t = IntArray(SW * SH)
		b.getPixels(a, 0, SW, 0, 0, SW, SH)
		repeat(3) {
			box(a, t, SW, SH, r); box(t, a, SH, SW, r)
		}
		for (i in a.indices) {
			val p = a[i]
			fun dim(shift: Int) = ((p shr shift and 255) * light / 100).coerceAtMost(255) shl shift
			a[i] = 0xFF000000.toInt() or dim(16) or dim(8) or dim(0)
		}
		b.setPixels(a, 0, SW, 0, 0, SW, SH)
	}

	/** Promedio móvil por filas; escribe traspuesto, de modo que dos pasadas cubren ambos ejes. */
	private fun box(src: IntArray, out: IntArray, w: Int, h: Int, r: Int) {
		val n = 2 * r + 1
		for (y in 0 until h) {
			var red = 0; var green = 0; var blue = 0
			val row = y * w
			for (i in -r..r) { val p = src[row + i.coerceIn(0, w - 1)]; red += p shr 16 and 255; green += p shr 8 and 255; blue += p and 255 }
			for (x in 0 until w) {
				out[x * h + y] = 0xFF000000.toInt() or (red / n shl 16) or (green / n shl 8) or (blue / n)
				val i = src[row + (x + r + 1).coerceAtMost(w - 1)]
				val o = src[row + (x - r).coerceAtLeast(0)]
				red += (i shr 16 and 255) - (o shr 16 and 255)
				green += (i shr 8 and 255) - (o shr 8 and 255)
				blue += (i and 255) - (o and 255)
			}
		}
	}

	private companion object { const val W = 1920; const val H = 1080; const val SW = 192; const val SH = 108 }
}
