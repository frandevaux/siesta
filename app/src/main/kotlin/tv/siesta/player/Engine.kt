package tv.siesta.player

import tv.siesta.R
import tv.siesta.data.tr
import android.content.Context
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters.AudioOffloadPreferences
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.RendererConfiguration
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.TsExtractor
import io.github.peerless2012.ass.media.AssHandler
import io.github.peerless2012.ass.media.factory.AssRenderersFactory
import io.github.peerless2012.ass.media.kt.withAssMkvSupport
import io.github.peerless2012.ass.media.parser.AssSubtitleParserFactory
import io.github.peerless2012.ass.media.render.AssRenderer
import org.json.JSONObject
import tv.siesta.app
import tv.siesta.data.Spoken
import tv.siesta.data.spokenLanguage
import tv.siesta.data.Api
import tv.siesta.data.askFile
import tv.siesta.data.DeviceProfile
import tv.siesta.data.Mode
import tv.siesta.data.objects

/** Corre los subtítulos respecto del video: positivo los atrasa, negativo los adelanta. */
class SubtitleShift {
	@Volatile var ms = 0L
	val clock = HlsClock()

	/** A los que dibujan texto (el de ExoPlayer y el de libass) se les dice que el video va por otro momento. */
	fun wrap(factory: RenderersFactory) = RenderersFactory { handler, video, audio, text, metadata ->
		factory.createRenderers(handler, video, audio, text, metadata).map { r ->
			if (r.trackType != C.TRACK_TYPE_TEXT && r !is AssRenderer) r else object : ForwardingRenderer(r) {
				/** Solo los que van aparte: los que vienen dentro del video ya siguen su reloj. */
				private var external = false

				override fun enable(configuration: RendererConfiguration, formats: Array<Format>, stream: SampleStream, positionUs: Long, joining: Boolean, mayRenderStartOfStream: Boolean, startPositionUs: Long, offsetUs: Long, id: MediaSource.MediaPeriodId) {
					external = isExternal(formats.firstOrNull()?.id)
					super.enable(configuration, formats, stream, positionUs, joining, mayRenderStartOfStream, startPositionUs, offsetUs, id)
				}

				override fun replaceStream(formats: Array<Format>, stream: SampleStream, startPositionUs: Long, offsetUs: Long, id: MediaSource.MediaPeriodId) {
					external = isExternal(formats.firstOrNull()?.id)
					super.replaceStream(formats, stream, startPositionUs, offsetUs, id)
				}

				override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
					val ahead = if (external && clock.active) clock.aheadUs() ?: return else 0
					super.render(positionUs - ahead - ms * 1000, elapsedRealtimeUs)
				}
			}
		}.toTypedArray()
	}
}

/** ExoPlayer con la misma configuración que DUNE (VideoManager.java): ffmpeg de respaldo y libass. */
fun buildPlayer(context: Context, ass: AssHandler, transfers: TransferListener, subtitles: SubtitleShift): ExoPlayer {
	val extractors = DefaultExtractorsFactory()
		.setTsExtractorTimestampSearchBytes(TsExtractor.DEFAULT_TIMESTAMP_SEARCH_BYTES * 3)
		.setConstantBitrateSeekingEnabled(true)
		.setConstantBitrateSeekingAlwaysEnabled(true)
	val assParser = AssSubtitleParserFactory(ass)
	val data = DefaultDataSource.Factory(context, OkHttpDataSource.Factory(context.app.api.http).setTransferListener(transfers))
	val normal = DefaultMediaSourceFactory(data, extractors.withAssMkvSupport(assParser, ass)).setSubtitleParserFactory(assParser)
	val renderers = DefaultRenderersFactory(context)
		.setEnableDecoderFallback(true)
		.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
	val selector = DefaultTrackSelector(context).apply {
		setParameters(buildUponParameters()
			.setAudioOffloadPreferences(AudioOffloadPreferences.Builder().setAudioOffloadMode(AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_ENABLED).build())
			.setAllowInvalidateSelectionsOnRendererCapabilitiesChange(true)
			.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true))
	}
	return ExoPlayer.Builder(context)
		.setRenderersFactory(subtitles.wrap(AssRenderersFactory(ass, renderers)))
		.setMediaSourceFactory(ServerSources(normal, data, assParser, subtitles.clock))
		.setTrackSelector(selector)
		// El valor de fábrica reserva unos 140 MB; en una tele de 2 GB alcanza con esto
		.setLoadControl(DefaultLoadControl.Builder().setTargetBufferBytes(64 * 1024 * 1024).build())
		.setAudioAttributes(androidx.media3.common.AudioAttributes.Builder()
			.setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
		.build()
		.also(ass::init)
		.also { it.addListener(object : Player.Listener {
			override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_READY) subtitles.clock.ready() }
		}) }
}

class Track(o: JSONObject) : Spoken {
	val index = o.optInt("Index")
	val type: String = o.optString("Type")
	override val language: String? = o.optString("Language").ifEmpty { null }
	override val title: String = o.optString("DisplayTitle").ifEmpty { language ?: tr(R.string.track_n, index) }
	/** Con español latino o de España ya distinguidos. */
	val spoken get() = spokenLanguage(language, title)
	val external = o.optBoolean("IsExternal")
	val delivery: String = o.optString("DeliveryMethod")
	val deliveryUrl: String? = o.optString("DeliveryUrl").ifEmpty { null }
	val codec: String = o.optString("Codec")
	override val forced = o.optBoolean("IsForced")
	val fps = o.optDouble("RealFrameRate", 0.0).toFloat()
}

/** Lo que el servidor decidió para este video: directo, remux o transcodificado. */
class Stream(val itemId: String, val sourceId: String, val session: String, val method: String, val url: String, val tracks: List<Track>, val defaultAudio: Int?) {
	val direct get() = method == "DirectPlay"
	/** Por qué el servidor no lo manda tal cual. */
	val reasons get() = Uri.parse(url).getQueryParameter("TranscodeReasons").orEmpty()
	val audio get() = tracks.filter { it.type == "Audio" && !it.external }
	val subtitles get() = tracks.filter { it.type == "Subtitle" }

	fun mediaItem(api: Api): MediaItem = MediaItem.Builder().setUri(url)
		.apply { if (!direct) setMimeType(MimeTypes.APPLICATION_M3U8) }
		.setSubtitleConfigurations(subtitles.filter { it.delivery == "External" && it.deliveryUrl != null }.map {
			MediaItem.SubtitleConfiguration.Builder(Uri.parse(api.absolute(it.deliveryUrl!!)))
				.setId("JF_EXTERNAL:${it.index}").setMimeType(subtitleMime(it)).setLanguage(it.language).setLabel(it.title).build()
		}).build()
}

/** [file]: el archivo ya conocido de este título, si se está volviendo a pedir. */
suspend fun Api.resolve(itemId: String, file: String?, startMs: Long, audio: Int?, subtitle: Int, mode: Mode, bitrate: Int): Stream {
	val info = askFile(file ?: itemId) { playbackInfo(itemId, DeviceProfile.json, startMs, audio, subtitle, it, mode, bitrate) }
	info.optString("ErrorCode").takeIf { it.isNotEmpty() && it != "null" }?.let { error(tr(R.string.server_answered, it)) }
	val source = info.optJSONArray("MediaSources").objects().firstOrNull() ?: error(tr(R.string.no_video_file))
	val transcoding = source.optString("TranscodingUrl").takeIf { it.isNotEmpty() && it != "null" }
	val sourceId = source.getString("Id")
	val (method, url) = when {
		mode == Mode.DIRECT && source.optBoolean("SupportsDirectPlay") -> "DirectPlay" to url("/Videos/$itemId/stream", "static" to true, "mediaSourceId" to sourceId, "tag" to source.optString("ETag").ifEmpty { null })
		transcoding != null -> (if (source.optBoolean("SupportsDirectStream")) "DirectStream" else "Transcode") to absolute(transcoding)
		else -> error(tr(R.string.unsupported))
	}
	return Stream(itemId, sourceId, info.optString("PlaySessionId"), method, url,
		source.optJSONArray("MediaStreams").objects().map(::Track), if (source.has("DefaultAudioStreamIndex")) source.optInt("DefaultAudioStreamIndex") else null)
}

private fun subtitleMime(t: Track): String {
	val ext = t.deliveryUrl?.substringBefore('?')?.substringAfterLast('.', "").orEmpty()
	return when (ext.ifEmpty { t.codec }.lowercase()) {
		"vtt", "webvtt" -> MimeTypes.TEXT_VTT
		"ass", "ssa" -> MimeTypes.TEXT_SSA
		"ttml" -> MimeTypes.APPLICATION_TTML
		else -> MimeTypes.APPLICATION_SUBRIP
	}
}

/** Elige la pista n del tipo pedido entre las que vienen dentro del video. */
fun ExoPlayer.selectAudio(ordinal: Int) {
	val group = currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }.getOrNull(ordinal) ?: return
	if (group.isSelected || !group.isSupported) return
	trackSelectionParameters = trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0)).build()
}

private fun isExternal(id: String?) = id?.contains("JF_EXTERNAL:") == true

/** null apaga los subtítulos: además de no pedirlos, se desactiva la pista para que ExoPlayer no elija una solo. */
fun ExoPlayer.selectSubtitle(stream: Stream, track: Track?): Boolean {
	val params = trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_TEXT)
	if (track == null || track.delivery == "Encode") {
		trackSelectionParameters = params.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
		return true
	}
	val groups = currentTracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }
	val group = if (track.delivery == "External") groups.firstOrNull { it.getTrackFormat(0).id?.endsWith("JF_EXTERNAL:${track.index}") == true }
	else groups.filterNot { isExternal(it.getTrackFormat(0).id) }
		.getOrNull(stream.subtitles.filter { it.delivery == track.delivery }.indexOfFirst { it.index == track.index })
	if (group == null) return false
	trackSelectionParameters = params.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
		.addOverride(TrackSelectionOverride(group.mediaTrackGroup, 0)).build()
	return true
}
