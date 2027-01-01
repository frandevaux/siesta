package tv.siesta

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import coil3.ImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.allowHardware
import coil3.request.bitmapConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import okio.Path.Companion.toOkioPath
import tv.siesta.data.Api
import tv.siesta.data.Prefs
import tv.siesta.data.Session
import tv.siesta.data.Updates
import tv.siesta.data.translate

class App : Application() {
	lateinit var session: Session
	lateinit var api: Api
	lateinit var prefs: Prefs
	lateinit var images: ImageLoader
	val updates by lazy { Updates(this, api.http) }

	/** Sube cuando cambia algo del usuario (avance, visto), para refrescar las pantallas. */
	val changes = MutableStateFlow(0)
	fun changed() { changes.update { it + 1 } }

	/** Para lo que tiene que terminar aunque se cierre la pantalla, como guardar el avance. */
	val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

	override fun onCreate() {
		super.onCreate()
		translate = { id, args -> getString(id, *args) }
		session = Session(this)
		prefs = Prefs(this)
		api = Api(session, cacheDir.resolve("json"))
		images = ImageLoader.Builder(this)
			.components { add(OkHttpNetworkFetcherFactory(callFactory = { api.http })) }
			// Las tarjetas visibles ya retienen su imagen: esto solo cubre ida y vuelta
			.memoryCache { MemoryCache.Builder().maxSizeBytes(24L * 1024 * 1024).build() }
			.diskCache {
				DiskCache.Builder().directory(cacheDir.resolve("img").toOkioPath())
					.maxSizeBytes(200L * 1024 * 1024).build()
			}
			.allowHardware(true)
			.bitmapConfig(Bitmap.Config.HARDWARE)
			.build()
	}
}

val Context.app get() = applicationContext as App
