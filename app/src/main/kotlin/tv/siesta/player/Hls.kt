package tv.siesta.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.TimestampAdjuster
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.source.WrappingMediaSource
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.text.SubtitleExtractor
import androidx.media3.extractor.text.SubtitleParser

/** Los trozos TS del servidor llevan 10 s de más en sus tiempos; los MP4, no. */
private const val TS_EXTRA_US = 10_000_000L
/** Cuánto antes se empiezan a leer los subtítulos: el video real puede venir atrasado hasta un cuadro clave. */
private const val EARLIER_US = 30_000_000L

/**
 * Cuánto adelanta el reproductor al video real, según la corrección que ExoPlayer les aplicó a los tiempos de los trozos.
 * null si todavía no leyó ninguno.
 */
fun aheadUs(offsetUs: Long, ts: Boolean): Long? = if (offsetUs == C.TIME_UNSET) null else offsetUs + if (ts) TS_EXTRA_US else 0

/**
 * Al reempaquetar sin recodificar, el servidor anuncia trozos de 6 s pero solo puede cortar en los cuadros clave: el video
 * llega varios segundos corrido de lo que dice la lista. ExoPlayer le cree a la lista, así que los subtítulos que van
 * aparte saldrían antes o después que la voz. Acá se mira el tiempo verdadero de cada trozo.
 */
class HlsClock {
	private class Chunk(val adjuster: TimestampAdjuster, val ts: Boolean)

	@Volatile private var chunk: Chunk? = null
	/** Hubo un salto y el reloj todavía es el de antes: dibujar ahora descartaría subtítulos que hacen falta. */
	@Volatile private var moving = false

	/** Lo que se ve llega por HLS; si va directo, no hay nada que corregir. */
	@Volatile var active = false
		private set

	fun start(hls: Boolean) { chunk = null; moving = false; active = hls }
	fun moved() { moving = true }
	fun ready() { moving = false }

	/** null mientras no se sabe. */
	fun aheadUs(): Long? = if (moving) null else chunk?.let { aheadUs(it.adjuster.timestampOffsetUs, it.ts) }

	fun extractors(parsers: SubtitleParser.Factory): HlsExtractorFactory {
		val base = DefaultHlsExtractorFactory().setSubtitleParserFactory(parsers)
		return object : HlsExtractorFactory {
			override fun createExtractor(uri: Uri, format: Format, muxed: List<Format>?, adjuster: TimestampAdjuster, headers: Map<String, List<String>>, input: ExtractorInput, id: PlayerId) =
				base.createExtractor(uri, format, muxed, adjuster, headers, input, id).also { chunk = Chunk(adjuster, uri.path.orEmpty().endsWith(".ts")) }
			override fun setSubtitleParserFactory(factory: SubtitleParser.Factory) = apply { base.setSubtitleParserFactory(factory) }
			@Deprecated("Lo pide la interfaz")
			override fun experimentalParseSubtitlesDuringExtraction(enabled: Boolean) = apply { @Suppress("DEPRECATION") base.experimentalParseSubtitlesDuringExtraction(enabled) }
			override fun experimentalSetCodecsToParseWithinGopSampleDependencies(codecs: Int) = apply { base.experimentalSetCodecsToParseWithinGopSampleDependencies(codecs) }
			override fun getOutputTextFormat(format: Format) = base.getOutputTextFormat(format)
		}
	}
}

/** Como la de ExoPlayer, pero lo que llega por HLS se arma acá para poder seguirle el reloj. */
class ServerSources(private val normal: MediaSource.Factory, private val data: DataSource.Factory, private val parsers: SubtitleParser.Factory, private val clock: HlsClock) : MediaSource.Factory by normal {
	override fun createMediaSource(item: MediaItem): MediaSource {
		val local = item.localConfiguration
		val hls = local?.mimeType == MimeTypes.APPLICATION_M3U8
		clock.start(hls)
		if (local == null || !hls) return normal.createMediaSource(item)
		val video = HlsMediaSource.Factory(data).setSubtitleParserFactory(parsers).setExtractorFactory(clock.extractors(parsers))
			.createMediaSource(item.buildUpon().setSubtitleConfigurations(emptyList()).build())
		val texts = local.subtitleConfigurations.map { Earlier(text(it), clock) }
		return if (texts.isEmpty()) video else MergingMediaSource(video, *texts.toTypedArray())
	}

	private fun text(s: MediaItem.SubtitleConfiguration): MediaSource {
		val format = Format.Builder().setId(s.id).setSampleMimeType(s.mimeType).setLanguage(s.language).setLabel(s.label)
			.setSelectionFlags(s.selectionFlags).setRoleFlags(s.roleFlags).build()
		return ProgressiveMediaSource.Factory(data, ExtractorsFactory { arrayOf(SubtitleExtractor(parsers.create(format), format)) })
			.createMediaSource(MediaItem.fromUri(s.uri))
	}
}

/** Subtítulos que se leen desde un poco antes de donde está el reproductor. */
private class Earlier(source: MediaSource, private val clock: HlsClock) : WrappingMediaSource(source) {
	override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startUs: Long): MediaPeriod =
		Period(mediaSource.createPeriod(id, allocator, startUs), clock)

	override fun releasePeriod(period: MediaPeriod) = mediaSource.releasePeriod((period as Period).base)

	private class Period(val base: MediaPeriod, private val clock: HlsClock) : MediaPeriod by base {
		private fun earlier(us: Long) = (us - EARLIER_US).coerceAtLeast(0)

		override fun prepare(callback: MediaPeriod.Callback, positionUs: Long) = base.prepare(object : MediaPeriod.Callback {
			override fun onPrepared(period: MediaPeriod) = callback.onPrepared(this@Period)
			override fun onContinueLoadingRequested(period: MediaPeriod) = callback.onContinueLoadingRequested(this@Period)
		}, positionUs)

		override fun selectTracks(selections: Array<ExoTrackSelection?>, keep: BooleanArray, streams: Array<SampleStream?>, reset: BooleanArray, positionUs: Long): Long {
			base.selectTracks(selections, keep, streams, reset, earlier(positionUs))
			return positionUs
		}

		override fun seekToUs(positionUs: Long): Long {
			clock.moved()
			base.seekToUs(earlier(positionUs))
			return positionUs
		}
	}
}
