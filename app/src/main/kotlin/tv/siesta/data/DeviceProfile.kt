package tv.siesta.data

import android.media.MediaFormat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Qué puede reproducir la tele. Es el perfil de DUNE (util/profile/deviceProfile.kt, GPL-2.0 o posterior) con sus
 * valores por defecto, escrito directo en JSON para no cargar el SDK completo.
 */
object DeviceProfile {
	const val MAX_BITRATE = 200_000_000

	private const val AUDIO = "aac,aac_latm,ac3,alac,dca,dts,eac3,flac,mlp,mp2,mp3,opus,pcm_alaw,pcm_mulaw,pcm_s16le,pcm_s20le,pcm_s24le,truehd,vorbis"

	/** Consultar los códecs es lento: se hace una sola vez y fuera del hilo principal. */
	val json: JSONObject by lazy(::build)

	private fun cond(op: String, prop: String, value: Any) =
		JSONObject().put("Condition", op).put("Property", prop).put("Value", value.toString()).put("IsRequired", false)

	private fun codec(name: String?, vararg conditions: JSONObject, apply: List<JSONObject> = emptyList(), type: String = "Video") =
		JSONObject().put("Type", type).put("Codec", name ?: JSONObject.NULL)
			.put("Conditions", JSONArray(conditions.toList())).put("ApplyConditions", JSONArray(apply))

	private fun build(): JSONObject {
		val t = MediaCodecCapabilitiesTest()
		val hevc = t.supportsHevc()
		val hevc10 = t.supportsHevcMain10()
		val avc = t.supportsAVC()
		val avc10 = t.supportsAVCHigh10()
		val av1 = t.supportsAV1()
		val avcProfiles = "high|main|baseline|constrained baseline"

		val codecs = JSONArray()
		fun add(o: JSONObject) { codecs.put(o) }

		add(codec("h264", if (avc) cond("EqualsAny", "VideoProfile", avcProfiles + if (avc10) "|high 10" else "") else cond("Equals", "VideoProfile", "none")))
		if (avc) add(codec("h264", cond("LessThanEqual", "VideoLevel", t.getAVCMainLevel()), apply = listOf(cond("EqualsAny", "VideoProfile", avcProfiles))))
		if (avc10) add(codec("h264", cond("LessThanEqual", "VideoLevel", t.getAVCHigh10Level()), apply = listOf(cond("Equals", "VideoProfile", "high 10"))))
		add(codec("h264", cond("LessThanEqual", "RefFrames", 12), apply = listOf(cond("GreaterThanEqual", "Width", 1200))))
		add(codec("h264", cond("LessThanEqual", "RefFrames", 4), apply = listOf(cond("GreaterThanEqual", "Width", 1900))))
		add(codec("hevc", if (hevc) cond("EqualsAny", "VideoProfile", if (hevc10) "main|main 10" else "main") else cond("Equals", "VideoProfile", "none")))
		if (hevc) add(codec("hevc", cond("LessThanEqual", "VideoLevel", t.getHevcMainLevel()), apply = listOf(cond("Equals", "VideoProfile", "main"))))
		if (hevc10) add(codec("hevc", cond("LessThanEqual", "VideoLevel", t.getHevcMain10Level()), apply = listOf(cond("Equals", "VideoProfile", "main 10"))))
		add(codec("av1", when {
			!av1 -> cond("Equals", "VideoProfile", "none")
			!t.supportsAV1Main10() -> cond("NotEquals", "VideoProfile", "main 10")
			else -> cond("NotEquals", "VideoProfile", "none")
		}))
		for ((name, mime) in listOf("h264" to MediaFormat.MIMETYPE_VIDEO_AVC, "hevc" to MediaFormat.MIMETYPE_VIDEO_HEVC, "av1" to "video/av01")) {
			val max = t.getMaxResolution(mime)
			add(codec(name, cond("LessThanEqual", "Width", max.width), cond("LessThanEqual", "Height", max.height)))
		}
		// Sin decodificador de Dolby Vision, el perfil 5 se vería verde y violeta: no tiene una imagen común de base
		val ranges = rangeTypes(t.supportsDolbyVision(), t.supportsDolbyVisionEL())
		for (name in listOf("hevc", "av1")) add(codec(name, cond("EqualsAny", "VideoRangeType", ranges.joinToString("|"))))
		// ExoPlayer no reconoce el Dolby Vision dentro de un TS: así el servidor lo reempaqueta en MP4
		add(codec("hevc", cond("EqualsAny", "VideoRangeType", ranges.filterNot { it.startsWith("DOVI") }.joinToString("|"))).put("Container", "ts"))
		add(codec(null, cond("LessThanEqual", "AudioChannels", 8), type = "VideoAudio"))

		val subtitles = JSONArray()
		fun sub(formats: String, vararg methods: String) {
			for (f in formats.split(',')) for (m in methods) subtitles.put(JSONObject().put("Format", f).put("Method", m))
		}
		sub("vtt,webvtt", "Embed", "External", "Hls")
		sub("srt,subrip,ttml,mov_text,tx3g", "Embed", "External")
		sub("dvbsub,dvdsub,idx,pgs,pgssub", "Embed", "Encode")
		sub("ass,ssa", "Embed", "External", "Encode")

		return JSONObject()
			.put("Name", "Siesta")
			.put("MaxStaticBitrate", MAX_BITRATE)
			.put("MaxStreamingBitrate", MAX_BITRATE)
			.put("TranscodingProfiles", JSONArray(HLS_AUDIO.map { (container, audio) ->
				JSONObject().put("Type", "Video").put("Context", "Streaming").put("Container", container).put("Protocol", "hls")
					.put("VideoCodec", if (hevc) "hevc,h264" else "h264").put("AudioCodec", audio)
					.put("CopyTimestamps", false).put("EnableSubtitlesInManifest", true)
			}))
			.put("DirectPlayProfiles", JSONArray().put(
				JSONObject().put("Type", "Video").put("Container", "asf,hls,m4v,mkv,mov,mp4,ogm,ogv,ts,vob,webm,wmv,xvid")
					.put("VideoCodec", "av1,h264,hevc,mpeg,mpeg2video,vp8,vp9" + if (t.supportsVC1()) ",vc1" else "").put("AudioCodec", AUDIO)
			))
			.put("CodecProfiles", codecs)
			.put("SubtitleProfiles", subtitles)
	}
}

/** Audio de cada contenedor al convertir o reempaquetar. El servidor rechaza (error 400) las listas de más de 40 caracteres. */
val HLS_AUDIO = listOf("ts" to "aac,ac3,eac3,mp3", "mp4" to "aac,ac3,eac3,mp3,alac,flac,opus,dts")

/** Tipos de imagen que la tele muestra bien. Los de Dolby Vision con una base común se ven igual sin él, en HDR. */
fun rangeTypes(dolbyVision: Boolean, enhancementLayer: Boolean) = listOf("SDR", "HDR10", "HDR10Plus", "HLG", "DOVIWithSDR", "DOVIWithHDR10", "DOVIWithHDR10Plus", "DOVIWithHLG") +
	(if (dolbyVision) listOf("DOVI") else emptyList()) + (if (enhancementLayer) listOf("DOVIWithEL", "DOVIWithELHDR10Plus") else emptyList())
