package tv.siesta.player

import tv.siesta.R
import tv.siesta.data.tr
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import io.github.peerless2012.ass.media.AssHandler
import io.github.peerless2012.ass.media.type.AssRenderType
import io.github.peerless2012.ass.media.widget.AssSubtitleView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import tv.siesta.app
import tv.siesta.data.DisplayRate
import tv.siesta.data.HttpError
import tv.siesta.data.Item
import tv.siesta.data.bestRate
import tv.siesta.data.inLanguage
import tv.siesta.data.Mode
import tv.siesta.data.Segment
import tv.siesta.data.TICKS_PER_MS
import tv.siesta.data.reshuffle
import tv.siesta.ui.Fonts
import tv.siesta.ui.Option
import tv.siesta.ui.Panel
import tv.siesta.ui.Pill
import tv.siesta.ui.dp
import java.io.IOException
import java.util.concurrent.atomic.AtomicLong

class PlayerActivity : Activity(), Player.Listener {
	private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
	private val api get() = app.api
	private lateinit var player: ExoPlayer
	private lateinit var root: FrameLayout
	private lateinit var frame: AspectRatioFrameLayout
	private lateinit var subtitles: SubtitleView
	private var shown = emptyList<Cue>()
	private lateinit var captions: Captions
	private lateinit var captionsFrame: AspectRatioFrameLayout
	private lateinit var controls: Controls
	private lateinit var spinner: ProgressBar
	private lateinit var skip: Pill
	private var panel: Panel? = null

	private var queue = emptyList<String>()
	private var index = 0
	/** Mezcla para dejar de fondo: no termina, no pregunta y no toca lo visto ni el avance. */
	private var ambient = false
	private var failures = 0
	private var item: Item? = null
	private var next: Item? = null
	private var stream: Stream? = null
	private var segments = emptyList<Segment>()
	private var segment: Segment? = null
	private var segmentUntil = 0L

	private var audioIndex: Int? = null
	private var subtitleIndex = -1
	private var audioLanguage: String? = null
	private var subtitleLanguage: String? = null
	private var tracksApplied = false
	private var speed = 1f
	private val prefs get() = app.prefs
	private var mbps = 200
	private lateinit var media: MediaControls
	private var mode = Mode.DIRECT
	private val shift = SubtitleShift()

	/** Momento de apagar (reloj de arranque), 0 sin temporizador o [AT_END] al terminar lo que se está viendo. */
	private var sleepAt = 0L
	private var sleepMinutes = 0
	private var warned = false

	private val bytes = AtomicLong()
	private val counter = object : TransferListener {
		override fun onTransferInitializing(source: DataSource, spec: DataSpec, network: Boolean) = Unit
		override fun onTransferStart(source: DataSource, spec: DataSpec, network: Boolean) = Unit
		override fun onBytesTransferred(source: DataSource, spec: DataSpec, network: Boolean, count: Int) { bytes.addAndGet(count.toLong()) }
		override fun onTransferEnd(source: DataSource, spec: DataSpec, network: Boolean) = Unit
	}

	private var loading: Job? = null
	private var retrying: Job? = null
	/** Cortes de red seguidos. */
	private var cuts = 0
	private var hiding: Job? = null
	private var commit: Job? = null
	private var scrub: Long? = null
	private var reporting = false
	private var lastReport = 0L

	override fun onCreate(state: Bundle?) {
		super.onCreate(state)
		Fonts.init(this)
		window.setBackgroundDrawable(null)
		queue = intent.getStringArrayExtra(IDS)?.toList().orEmpty()
		if (queue.isEmpty()) return finish()
		ambient = intent.getBooleanExtra(AMBIENT, false)
		mbps = prefs.maxMbps
		// Al mezclar de fondo se arranca siempre sin subtítulos
		if (!ambient) subtitleLanguage = prefs.subtitleLanguage.ifEmpty { null }

		val ass = AssHandler(AssRenderType.OVERLAY)
		player = buildPlayer(this, ass, counter, shift)
		player.addListener(this)
		player.addAnalyticsListener(object : AnalyticsListener {
			override fun onAudioInputFormatChanged(time: AnalyticsListener.EventTime, format: Format, reuse: DecoderReuseEvaluation?) {
				Log.i(TAG, "Audio: ${format.language} ${format.sampleMimeType} ${format.channelCount} canales")
			}
			override fun onVideoInputFormatChanged(time: AnalyticsListener.EventTime, format: Format, reuse: DecoderReuseEvaluation?) {
				Log.i(TAG, "Video: ${format.width}x${format.height} ${format.sampleMimeType}")
			}
		})
		media = MediaControls(this, player, onNext = { if (ambient || next != null) playNext() }, onStop = ::finish)
		build(ass)
		start(queue[0], intent.getLongExtra(START, 0))
		scope.launch { while (true) { tick(); delay(250) } }
	}

	private fun build(ass: AssHandler) {
		root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK); clipChildren = false }
		val surface = SurfaceView(this)
		subtitles = SubtitleView(this).apply {
			setStyle(CaptionStyleCompat(Color.WHITE, 0, 0, CaptionStyleCompat.EDGE_TYPE_NONE, 0, Fonts.semibold))
			setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * prefs.subtitleSize)
			addView(AssSubtitleView(this@PlayerActivity, ass))
		}
		frame = AspectRatioFrameLayout(this).apply { addView(surface) }
		captions = Captions(this).apply { addView(subtitles) }
		captionsFrame = AspectRatioFrameLayout(this).apply { addView(captions) }
		root.addView(frame, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.CENTER))
		spinner = ProgressBar(this).apply { indeterminateTintList = android.content.res.ColorStateList.valueOf(Color.WHITE); visibility = View.GONE }
		root.addView(spinner, FrameLayout.LayoutParams(dp(44), dp(44), Gravity.CENTER))
		controls = Controls(this, scope).apply { visibility = View.GONE }
		root.addView(controls, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
		// Encima de los controles: si no, el sombreado los oscurece
		root.addView(captionsFrame, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.CENTER))
		skip = Pill(this, "") { skipSegment() }.apply { visibility = View.GONE }
		root.addView(skip, FrameLayout.LayoutParams(WRAP_CONTENT, dp(42), Gravity.BOTTOM or Gravity.END).apply { rightMargin = dp(48); bottomMargin = dp(48) })
		setContentView(root)
		player.setVideoSurfaceView(surface)
	}

	// Carga

	private fun start(id: String, startMs: Long, wanted: Mode = Mode.DIRECT) {
		val mode = if (wanted == Mode.DIRECT && prefs.needsRemux(id)) Mode.REMUX else wanted
		loading?.cancel()
		retrying?.cancel()
		loading = scope.launch {
			try {
				spinner.visibility = View.VISIBLE
				if (item?.id != id) {
					next = null
					segments = emptyList()
					audioIndex = null
					subtitleIndex = -1
					shift.ms = 0
					controls.timeline.reset()
				}
				// Si falla suelto cancela todo lo demás y cierra la app: el error se mira recién al esperarlo
				val itemAsync = async { runCatching { item?.takeIf { it.id == id } ?: api.item(id) } }
				var s = api.resolve(id, stream?.takeIf { it.itemId == id }?.sourceId, startMs, audioIndex, subtitleIndex, mode, mbps * 1_000_000)
				// Los subtítulos de Ajustes, o lo que se eligió a mano en el episodio anterior
				if (item?.id != id) {
					audioIndex = s.audio.inLanguage(audioLanguage)?.index
					subtitleIndex = s.subtitles.inLanguage(subtitleLanguage)?.index ?: -1
					val burned = s.subtitles.firstOrNull { it.index == subtitleIndex }?.delivery == "Encode"
					if (burned || (!s.direct && audioIndex != null && audioIndex != s.defaultAudio)) s = api.resolve(id, s.sourceId, startMs, audioIndex, subtitleIndex, mode, mbps * 1_000_000)
				}
				val it = itemAsync.await().getOrThrow()
				item = it
				stream = s
				this@PlayerActivity.mode = mode
				bytes.set(0)
				tracksApplied = false
				matchRate(s)
				media.show(it)
				Log.i(TAG, "${it.name}: ${s.method} ${s.reasons}" + if (ambient) " (mezcla ${index + 1}/${queue.size})" else "")
				controls.setTitle(it)
				controls.timeline.duration = it.runtimeMs
				updateButtons()
				player.setMediaItem(s.mediaItem(api), startMs)
				player.setPlaybackSpeed(speed)
				player.prepare()
				player.play()
				if (segments.isEmpty() && !ambient) launch { segments = api.segments(id).also { Log.i(TAG, "Segmentos: " + it.joinToString { s -> "${s.type} ${clock(s.startMs)}-${clock(s.endMs)}" }) } }
				if (next == null && !ambient) launch {
					next = runCatching {
						queue.getOrNull(index + 1)?.let { n -> api.item(n) } ?: if (it.isEpisode && queue.size == 1) api.episodeAfter(it) else null
					}.getOrNull()
					updateButtons()
				}
			} catch (e: CancellationException) { throw e } catch (e: Exception) {
				Log.e(TAG, "No se pudo abrir", e)
				if (e is IOException && e !is HttpError && item?.id == id && waitNetwork { start(id, startMs, mode) }) return@launch
				fail(e.message)
			}
		}
	}

	/** Pone la tele en la frecuencia del video (24, 25, 50…) para que los paneos no salten. */
	private fun matchRate(s: Stream) {
		if (!prefs.matchRate) return
		val screen = window.decorView.display ?: return
		fun of(m: android.view.Display.Mode) = DisplayRate(m.modeId, m.physicalWidth, m.physicalHeight, m.refreshRate)
		val best = bestRate(screen.supportedModes.map(::of), of(screen.mode), s.tracks.firstOrNull { it.type == "Video" }?.fps ?: 0f) ?: return
		if (best.id == screen.mode.modeId) return
		Log.i(TAG, "Pantalla a ${best.width}x${best.height} ${best.rate} Hz")
		window.attributes = window.attributes.apply { preferredDisplayModeId = best.id }
	}

	private fun fail(why: String?) {
		// De fondo, un archivo roto se saltea; si fallan varios seguidos el problema es otro
		if (ambient && ++failures < 3) return playNext()
		Toast.makeText(this, why?.let { tr(R.string.play_failed_why, it) } ?: tr(R.string.play_failed), Toast.LENGTH_LONG).show()
		finish()
	}

	/** Un corte de red no es un problema del video: se espera y se pide otra vez igual, sin cargar al servidor con una conversión. */
	private fun waitNetwork(again: () -> Unit): Boolean {
		if (++cuts > 5) return false
		Log.i(TAG, "Sin red, intento $cuts")
		spinner.visibility = View.VISIBLE
		retrying = scope.launch { delay(3000); retrying = null; again() }
		return true
	}

	private fun restart(mode: Mode = this.mode) { val at = player.currentPosition; report(STOPPED); item?.let { start(it.id, at, mode) } }

	private fun playNext() {
		if (ambient && index + 1 >= queue.size) {
			queue = reshuffle(queue, queue.last())
			index = -1
		}
		val id = queue.getOrNull(index + 1) ?: next?.id ?: return finish()
		report(STOPPED)
		if (index + 1 < queue.size) index++ else { queue = listOf(id); index = 0 }
		segment = null
		skip.visibility = View.GONE
		start(id, 0)
	}

	// Eventos del reproductor

	override fun onTracksChanged(tracks: Tracks) {
		val s = stream ?: return
		if (tracks.isEmpty || tracksApplied) return
		tracksApplied = true
		if (s.direct) (audioIndex ?: s.defaultAudio)?.let { i -> s.audio.indexOfFirst { it.index == i }.takeIf { it >= 0 }?.let(player::selectAudio) }
		player.selectSubtitle(s, s.subtitles.firstOrNull { it.index == subtitleIndex })
	}

	override fun onCues(cues: CueGroup) {
		shown = cues.cues.map { it.softened(dp(5f), dp(1f), lift = cues.cues.size == 1) }
		drawCues()
	}

	/** Con un panel abierto, los subtítulos se acomodan en el lugar que deja libre. */
	private fun drawCues() {
		val taken = if (panel == null) 0 else dp(400)
		subtitles.getChildAt(0).setPadding(0, 0, taken, 0)
		subtitles.setCues(if (taken == 0 || subtitles.width == 0) shown else shown.map { it.beside(1f - taken.toFloat() / subtitles.width) })
	}

	override fun onVideoSizeChanged(size: VideoSize) {
		if (size.height > 0) for (f in listOf(frame, captionsFrame)) f.setAspectRatio(size.width * size.pixelWidthHeightRatio / size.height)
	}

	override fun onIsPlayingChanged(playing: Boolean) {
		if (playing) { failures = 0; cuts = 0 }
		if (playing) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
		if (playing) { report(if (reporting) PROGRESS else STARTED); hideLater() } else if (reporting && player.playbackState == Player.STATE_READY) report(PROGRESS)
	}

	override fun onPlaybackStateChanged(state: Int) {
		spinner.visibility = if (state == Player.STATE_BUFFERING) View.VISIBLE else View.GONE
		if (state == Player.STATE_ENDED) { if (sleepAt == AT_END) sleep() else playNext() }
	}

	override fun onPlayerError(error: PlaybackException) {
		Log.e(TAG, "Error de reproducción", error)
		if (error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED || error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT) {
			if (!waitNetwork(::restart)) fail(tr(R.string.no_connection))
			return
		}
		// Si falla, se le pide al servidor primero que lo reempaquete y después que lo recodifique
		Mode.entries.getOrNull(mode.ordinal + 1)?.let(::restart) ?: fail(error.errorCodeName)
	}

	// Avance

	private fun report(event: String) {
		val s = stream ?: return
		// Si no llegó a empezar no hay un final para informar, pero la conversión ya está en marcha
		val silent = ambient || event == STOPPED && !reporting
		reporting = event != STOPPED
		lastReport = System.currentTimeMillis()
		if (silent) {
			if (!s.direct) app.scope.launch { if (event == STOPPED) api.stopEncoding(s.session) else api.keepEncoding(s.session) }
			return
		}
		val body = JSONObject()
			.put("ItemId", s.itemId).put("MediaSourceId", s.sourceId).put("PlaySessionId", s.session)
			.put("PositionTicks", player.currentPosition * TICKS_PER_MS)
			.put("IsPaused", !player.playWhenReady).put("CanSeek", true).put("PlayMethod", s.method)
			.put("SubtitleStreamIndex", subtitleIndex)
		(audioIndex ?: s.defaultAudio)?.let { body.put("AudioStreamIndex", it) }
		app.scope.launch {
			api.report(event, body)
			if (event == STOPPED) app.changed()
		}
	}

	/** Hay MKV editados con la lista de pistas al final: ExoPlayer leería gigas antes de arrancar. */
	private fun checkHeader() {
		if (mode == Mode.DIRECT && loading?.isActive != true && player.playbackState == Player.STATE_BUFFERING &&
			player.currentTracks.isEmpty && bytes.get() > 48L * 1024 * 1024) {
			Log.i(TAG, "Sin pistas al comienzo del archivo: se pide reempaquetado")
			bytes.set(0)
			item?.let { prefs.setNeedsRemux(it.id) }
			val at = player.currentPosition
			player.stop()
			item?.let { start(it.id, at, Mode.REMUX) }
		}
	}

	private fun tick() {
		checkHeader()
		checkSleep()
		val position = player.currentPosition
		val s = segments.firstOrNull { it.type in SKIPPABLE && position in it.startMs until it.endMs - 1000 }
		if (s != segment) {
			segment = s
			if (s != null && prefs.intros == "auto" && s.type in AUTO) { player.seekTo(s.endMs); return }
			segmentUntil = if (s == null || (prefs.intros == "off" && s.type in AUTO)) 0 else System.currentTimeMillis() + 8000
			if (s != null) skip.text = when {
				s.type == "Outro" && next != null -> tr(R.string.next_episode)
				s.type == "Outro" -> tr(R.string.skip_credits)
				s.type == "Recap" -> tr(R.string.skip_recap)
				s.type == "Commercial" -> tr(R.string.skip_ads)
				else -> tr(R.string.skip_intro)
			}
		}
		val show = segment != null && System.currentTimeMillis() < segmentUntil && controls.visibility != View.VISIBLE
		captions.raised = show || controls.visibility != View.GONE
		if (show != (skip.visibility == View.VISIBLE)) {
			skip.visibility = if (show) View.VISIBLE else View.GONE
			if (show) skip.requestFocus()
		}
		// También en pausa: si no, el servidor corta la conversión al minuto y da por terminada la reproducción a los cinco
		if (reporting && System.currentTimeMillis() - lastReport > (if (player.isPlaying) 5000 else 15_000)) report(PROGRESS)
		if (controls.visibility == View.VISIBLE) with(controls.timeline) {
			if (scrub == null) this.position = position
			if (player.duration > 0) duration = player.duration
			buffered = player.bufferedPosition
			paused = !player.playWhenReady
			invalidate()
		}
	}

	// Temporizador

	private fun checkSleep() {
		if (sleepAt <= 0) return
		val left = sleepAt - SystemClock.elapsedRealtime()
		if (left <= 0) return sleep()
		if (left < 60_000 && !warned) {
			warned = true
			Toast.makeText(this, tr(R.string.sleep_soon), Toast.LENGTH_LONG).show()
		}
		// El último tramo baja el volumen de a poco para no despertar a nadie con el corte
		player.volume = (left / 20_000f).coerceAtMost(1f)
	}

	private fun sleep() {
		Log.i(TAG, "Temporizador cumplido; apagar la pantalla: ${ScreenOff.allowed(this)}")
		sleepAt = 0
		player.pause()
		ScreenOff.now(this)
		finish()
	}

	private fun pickSleep(): Unit = openPanel(tr(R.string.sleep_timer), listOf(0 to tr(R.string.off), -1 to tr(R.string.sleep_at_end), 30 to null, 60 to null, 90 to null).map { (m, label) ->
		Option(label ?: tr(R.string.sleep_minutes, m), m == sleepMinutes) {
			sleepMinutes = m
			sleepAt = when (m) { 0 -> 0; -1 -> AT_END; else -> SystemClock.elapsedRealtime() + m * 60_000L }
			warned = false
			player.volume = 1f
			updateButtons()
			if (m != 0 && !ScreenOff.allowed(this)) Toast.makeText(this, tr(R.string.sleep_no_screen), Toast.LENGTH_LONG).show()
		}
	})

	private fun skipSegment() {
		val s = segment ?: return
		skip.visibility = View.GONE
		segmentUntil = 0
		if (s.type == "Outro" && next != null) playNext() else player.seekTo(s.endMs)
	}

	// Controles

	private fun updateButtons() = controls.setButtons(buildList {
		val s = stream
		if (s != null && s.subtitles.isNotEmpty()) add(tr(R.string.subtitles) to ::pickSubtitle)
		if (s != null && s.audio.size > 1) add(tr(R.string.audio) to ::pickAudio)
		if (item?.chapters.orEmpty().size > 1) add(tr(R.string.chapters) to ::pickChapter)
		if (ambient || sleepMinutes != 0) add(((if (sleepMinutes == 0) "" else "✓  ") + tr(R.string.sleep_timer)) to ::pickSleep)
		if (ambient) add(tr(R.string.next) to ::playNext) else if (next != null) add((if (next?.isEpisode == true) tr(R.string.next_episode) else tr(R.string.next)) to ::playNext)
	}, ::more)

	private fun pickSubtitle() = openPanel(tr(R.string.subtitles), listOf(Option(tr(R.string.off), subtitleIndex < 0) { setSubtitle(null) }) +
		stream!!.subtitles.map { t -> Option(t.title, t.index == subtitleIndex) { setSubtitle(t) } })

	private fun setSubtitle(t: Track?) {
		val s = stream ?: return
		val burned = s.subtitles.firstOrNull { it.index == subtitleIndex }?.delivery == "Encode"
		subtitleIndex = t?.index ?: -1
		subtitleLanguage = t?.spoken
		if (burned || t?.delivery == "Encode") return restart()
		if (!player.selectSubtitle(s, t)) Toast.makeText(this, tr(R.string.subtitle_unavailable), Toast.LENGTH_SHORT).show()
	}

	private fun pickAudio() = openPanel(tr(R.string.audio), stream!!.audio.mapIndexed { n, t ->
		Option(t.title, t.index == (audioIndex ?: stream!!.defaultAudio)) {
			audioIndex = t.index
			audioLanguage = t.spoken
			if (stream!!.direct) player.selectAudio(n) else restart()
		}
	})

	private fun pickChapter() {
		val all = item?.chapters.orEmpty()
		val now = all.indexOfLast { it.startMs <= player.currentPosition }
		openPanel(tr(R.string.chapters), all.mapIndexed { i, c -> Option("${clock(c.startMs)}   ${c.name}", i == now) { player.seekTo(c.startMs) } })
	}

	private fun more() = openPanel(tr(R.string.more_options), listOfNotNull(
		Option(tr(R.string.from_start), plain = true) { player.seekTo(0) },
		Option(tr(R.string.sleep_timer), plain = true, action = ::pickSleep),
		// Los que vienen quemados en la imagen no se pueden correr
		if (stream?.subtitles?.any { it.index == subtitleIndex && it.delivery != "Encode" } == true)
			Option(tr(R.string.sync_subtitles), plain = true) { syncSubtitles() } else null,
		Option(tr(R.string.speed), plain = true, action = ::pickSpeed),
		Option(tr(R.string.quality), plain = true, action = ::pickQuality),
		Option(tr(R.string.picture), plain = true, action = ::pickZoom),
	))

	/** Queda abierto para corregir de a poco mirando el resultado. */
	private fun syncSubtitles(focus: Int = 0): Unit {
		val now = "%+.1f s".format(shift.ms / 1000f).takeIf { shift.ms != 0L } ?: tr(R.string.sync_none)
		fun move(to: Long) {
			val later = to > shift.ms
			shift.ms = to
			// ExoPlayer ya descartó las líneas que adelantó: buscar las vuelve a leer (la misma posición exacta la ignora)
			if (later && to <= 0) player.seekTo((player.currentPosition - 1).coerceAtLeast(0))
		}
		val steps = listOf(tr(R.string.sync_earlier_half) to -500L, tr(R.string.sync_later_half) to 500L, tr(R.string.sync_earlier_tenth) to -100L, tr(R.string.sync_later_tenth) to 100L)
		openPanel(tr(R.string.sync_title, now), steps.mapIndexed { i, (label, d) -> Option(label, plain = true, focused = i == focus) { move(shift.ms + d); syncSubtitles(i) } } +
			Option(tr(R.string.sync_reset), plain = true) { move(0); syncSubtitles() })
	}

	private fun pickQuality() = openPanel(tr(R.string.quality) + when (stream?.method) {
		"DirectPlay" -> "  ·  " + tr(R.string.play_original)
		"DirectStream" -> "  ·  " + tr(R.string.play_repackaged)
		"Transcode" -> "  ·  " + tr(R.string.play_converted)
		else -> ""
	}, QUALITIES.map { (label, v) ->
		Option(label, v == mbps) { if (v != mbps) { mbps = v; restart(Mode.DIRECT) } }
	})

	private fun pickZoom() = openPanel(tr(R.string.picture), listOf(
		tr(R.string.zoom_original) to AspectRatioFrameLayout.RESIZE_MODE_FIT, tr(R.string.zoom_crop) to AspectRatioFrameLayout.RESIZE_MODE_ZOOM,
		tr(R.string.zoom_stretch) to AspectRatioFrameLayout.RESIZE_MODE_FILL,
	).map { (label, v) -> Option(label, frame.resizeMode == v) { frame.resizeMode = v; captionsFrame.resizeMode = v } })

	private fun pickSpeed() = openPanel(tr(R.string.speed), listOf(.5f, .75f, 1f, 1.25f, 1.5f, 2f).map { v ->
		Option(if (v == 1f) tr(R.string.speed_normal) else "${v.toString().removeSuffix(".0")}×", v == speed) { speed = v; player.setPlaybackSpeed(v) }
	})

	private fun openPanel(title: String, options: List<Option>) {
		hiding?.cancel()
		closePanel()
		panel = Panel(this, title, options) { closePanel(); hide() }.also {
			root.addView(it, FrameLayout.LayoutParams(dp(340), WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { rightMargin = dp(48); bottomMargin = dp(48); topMargin = dp(48) })
		}
		controls.visibility = View.INVISIBLE
		drawCues()
	}

	private fun closePanel() { panel?.let(root::removeView); panel = null; drawCues() }

	private fun show() {
		if (controls.visibility != View.VISIBLE) {
			controls.visibility = View.VISIBLE
			skip.visibility = View.GONE
			captions.raised = true
			controls.timeline.requestFocus()
			controls.alpha = 0f
			controls.animate().alpha(1f).setDuration(200).start()
			tick()
		}
		hideLater()
	}

	private fun hide() {
		hiding?.cancel()
		controls.visibility = View.GONE
		scrubbing(false)
		captions.raised = false
	}

	private fun scrubbing(on: Boolean) {
		controls.scrubbing(on)
		// La miniatura ocupa el mismo lugar que los subtítulos
		captions.visibility = if (on && item?.trickplay != null) View.INVISIBLE else View.VISIBLE
	}

	private fun hideLater() {
		hiding?.cancel()
		hiding = scope.launch { delay(4000); if (player.playWhenReady && scrub == null && panel == null) hide() }
	}

	private fun toggle() { if (player.playWhenReady) player.pause() else player.play(); show() }

	/** Acumula los toques y busca una sola vez al soltar; mantener apretado acelera. */
	private fun scrubBy(ms: Long, repeats: Int) {
		if (!player.isCurrentMediaItemSeekable) return
		show()
		controls.timeline.requestFocus()
		val duration = controls.timeline.duration.coerceAtLeast(1)
		val to = ((scrub ?: player.currentPosition) + ms * (if (repeats > 30) 4 else if (repeats > 12) 2 else 1)).coerceIn(0, duration - 1000)
		scrub = to
		scrubbing(true)
		controls.timeline.position = to
		controls.timeline.invalidate()
		item?.let { controls.timeline.loadPreview(it, to) }
		commit?.cancel()
		commit = scope.launch { delay(600); commitScrub() }
	}

	private fun commitScrub() {
		commit?.cancel()
		scrub?.let(player::seekTo)
		scrub = null
		scrubbing(false)
		hideLater()
	}

	override fun dispatchKeyEvent(event: KeyEvent): Boolean {
		val code = event.keyCode
		val down = event.action == KeyEvent.ACTION_DOWN
		panel?.let { p ->
			if (code == KeyEvent.KEYCODE_BACK) { if (!down) { closePanel(); show() }; return true }
			if (code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN) { if (down) p.move(if (code == KeyEvent.KEYCODE_DPAD_UP) -1 else 1); return true }
			if (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT) return true
			return super.dispatchKeyEvent(event)
		}
		val visible = controls.visibility == View.VISIBLE
		val onTimeline = !visible || controls.timeline.isFocused
		when (code) {
			KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
				if (visible && !onTimeline) { hideLater(); return super.dispatchKeyEvent(event) }
				if (down && event.repeatCount == 0) when {
					skip.visibility == View.VISIBLE -> skipSegment()
					scrub != null -> commitScrub()
					else -> toggle()
				}
			}
			KeyEvent.KEYCODE_DPAD_LEFT -> if (down) { if (onTimeline) scrubBy(-prefs.back * 1000L, event.repeatCount) else { controls.moveButton(-1); hideLater() } }
			KeyEvent.KEYCODE_DPAD_RIGHT -> if (down) { if (onTimeline) scrubBy(prefs.forward * 1000L, event.repeatCount) else { controls.moveButton(1); hideLater() } }
			KeyEvent.KEYCODE_DPAD_DOWN -> if (down) { if (visible) { controls.focusButtons(); hideLater() } else show() }
			KeyEvent.KEYCODE_DPAD_UP -> if (down) { show(); controls.timeline.requestFocus() }
			KeyEvent.KEYCODE_BACK -> if (!down) when {
				scrub != null -> { scrub = null; commit?.cancel(); scrubbing(false); hideLater() }
				visible -> hide()
				else -> finish()
			}
			KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_SPACE -> if (down && event.repeatCount == 0) toggle()
			KeyEvent.KEYCODE_MEDIA_PLAY -> if (down) player.play()
			KeyEvent.KEYCODE_MEDIA_PAUSE -> if (down) { player.pause(); show() }
			KeyEvent.KEYCODE_MEDIA_REWIND -> if (down) scrubBy(-prefs.back * 1000L, event.repeatCount)
			KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> if (down) scrubBy(prefs.forward * 1000L, event.repeatCount)
			KeyEvent.KEYCODE_MEDIA_NEXT -> if (down && (ambient || next != null)) playNext()
			KeyEvent.KEYCODE_MEDIA_PREVIOUS -> if (down) player.seekTo(0)
			KeyEvent.KEYCODE_MEDIA_STOP -> if (down) finish()
			else -> return super.dispatchKeyEvent(event)
		}
		return true
	}

	/** Al salir se libera todo: el decodificador y la memoria no quedan tomados en segundo plano. */
	override fun onStop() {
		super.onStop()
		if (::player.isInitialized) {
			report(STOPPED)
			scope.cancel()
			media.release()
			player.release()
		}
		if (!isFinishing) finish()
	}

	companion object {
		val QUALITIES get() = listOf(tr(R.string.quality_max) to 200, "40 Mbps" to 40, "20 Mbps" to 20, "10 Mbps" to 10, "6 Mbps" to 6, "3 Mbps" to 3)
		const val IDS = "ids"
		const val START = "start"
		const val AMBIENT = "ambient"
		private const val AT_END = -1L
		private const val TAG = "Siesta"
		private const val STARTED = ""
		private const val PROGRESS = "/Progress"
		private const val STOPPED = "/Stopped"
		private val AUTO = setOf("Intro", "Recap", "Commercial")
		private val SKIPPABLE = setOf("Intro", "Outro", "Recap", "Preview", "Commercial")
	}
}
