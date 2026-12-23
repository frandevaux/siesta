/**
 * Qué puede reproducir la tele. Sigue las tablas de formatos de LG (webOS TV 6 a 26) y, para HDR y
 * Dolby Vision, las reglas de jellyfin-web (scripts/browserDeviceProfile.js, GPL-2.0).
 */
export const MAX_BITRATE = 200000000

const cond = (Condition, Property, Value) => ({ Condition, Property, Value: String(Value), IsRequired: false })

export function buildProfile({ version, dolbyVision, dts }) {
	const surround = 'aac,ac3,eac3,mp3' + (dts ? ',dca,dts' : '')
	const HDR = 'SDR|HDR10|HDR10Plus|HLG'
	// Sin Dolby Vision la tele igual muestra la capa HDR de base; el perfil 5 no la tiene y hay que convertirlo
	const DV = '|DOVIWithSDR|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid' + (dolbyVision ? '|DOVI' : '')
	const direct = (Container, VideoCodec, AudioCodec) => ({ Type: 'Video', Container, VideoCodec, AudioCodec })
	const codec = (Codec, Conditions, extra) => ({ Type: 'Video', Codec, Conditions, ...extra })

	const codecs = [
		codec('h264', [cond('EqualsAny', 'VideoProfile', 'high|main|baseline|constrained baseline'), cond('EqualsAny', 'VideoRangeType', 'SDR'), cond('LessThanEqual', 'VideoLevel', 51)]),
		codec('hevc', [cond('EqualsAny', 'VideoProfile', 'main|main 10'), cond('EqualsAny', 'VideoRangeType', HDR + DV), cond('LessThanEqual', 'VideoLevel', 153)]),
		codec('vp9', [cond('EqualsAny', 'VideoRangeType', HDR)]),
		codec('av1', [cond('EqualsAny', 'VideoProfile', 'main'), cond('EqualsAny', 'VideoRangeType', HDR + DV), cond('LessThanEqual', 'VideoLevel', 15)]),
		codec(undefined, [cond('LessThanEqual', 'Width', 3840), cond('LessThanEqual', 'Height', 2160)]),
		{ Type: 'VideoAudio', Codec: 'aac,opus,pcm_s16le,pcm_s24le', Conditions: [cond('LessThanEqual', 'AudioChannels', 6)] },
	]
	// Hasta webOS 24 el Dolby Vision solo anda en mp4 y ts: dentro de un MKV se pide reempaquetado
	if (dolbyVision && version < 25) codecs.push(codec('hevc', [cond('EqualsAny', 'VideoRangeType', HDR)], { Container: '-mp4,ts' }))

	return {
		Name: 'Siesta',
		MaxStaticBitrate: MAX_BITRATE,
		MaxStreamingBitrate: MAX_BITRATE,
		DirectPlayProfiles: [
			direct('mp4,m4v,mov', 'h264,hevc,av1,mpeg4', surround),
			direct('mkv', 'h264,hevc,av1,vp8,vp9,mpeg2video,mpeg4', `${surround},mp2,pcm_s16le,pcm_s24le${version >= 24 ? ',opus' : ''}`),
			direct('ts,mpegts,m2ts', 'h264,hevc,mpeg2video', `${surround},mp2`),
			direct('webm', 'vp8,vp9', 'vorbis,opus'),
		],
		// AC3 primero: es lo que mejor pasa a una barra de sonido por HDMI u óptico
		TranscodingProfiles: [{
			Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts',
			VideoCodec: 'h264,hevc', AudioCodec: 'ac3,eac3,aac,mp3', MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: false,
		}],
		CodecProfiles: codecs,
		// Los de texto los dibuja la app; los de imagen (PGS, DVD) los incrusta el servidor
		SubtitleProfiles: ['vtt', 'ass', 'ssa'].map(Format => ({ Format, Method: 'External' })),
	}
}
