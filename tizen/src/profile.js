import { tv } from './tv.js'

/**
 * Qué puede reproducir la tele con AVPlay, según las tablas de formatos de Samsung (2020 a 2026). Las reglas de Dolby
 * Vision siguen las de jellyfin-web (scripts/browserDeviceProfile.js, GPL-2.0). Si una tabla promete de más, el
 * reproductor le pide al servidor que lo reempaquete o lo convierta.
 */
export const MAX_BITRATE = 200000000

const cond = (Condition, Property, Value) => ({ Condition, Property, Value: String(Value), IsRequired: false })

export function profileFor({ version, uhd, uhd8k }) {
	// Ninguna Samsung desde 2018 abre DTS; TrueHD y FLAC no figuran en las tablas
	const audio = 'aac,ac3,eac3,mp3,mp2,opus,pcm_s16le,pcm_s24le'
	const HDR = 'SDR|HDR10|HDR10Plus|HLG'
	// Samsung no tiene Dolby Vision: muestra la capa HDR de base. El perfil 5 (DOVI) no la tiene y hay que convertirlo
	const DV = '|DOVIWithSDR|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid'
	// En 2020 las Full HD más chicas todavía no traían AV1
	const av1 = uhd || version >= 6 ? ',av1' : ''
	// Desde 2025 ya no está VC-1
	const vc1 = version < 9 ? ',vc1' : ''
	const [width, height] = uhd8k ? [7680, 4320] : uhd ? [3840, 2160] : [1920, 1080]
	const direct = (Container, VideoCodec, AudioCodec) => ({ Type: 'Video', Container, VideoCodec, AudioCodec })
	const codec = (Codec, ...Conditions) => ({ Type: 'Video', Codec, Conditions })

	return {
		Name: 'Siesta',
		MaxStaticBitrate: MAX_BITRATE,
		MaxStreamingBitrate: MAX_BITRATE,
		DirectPlayProfiles: [
			direct('mp4,m4v,mov', `h264,hevc,mpeg4${av1}`, audio),
			// Las tablas ponen VP8 y VP9 solo en WebM, que es un MKV con otro nombre
			direct('mkv', `h264,hevc,vp8,vp9,mpeg2video,mpeg4${av1}${vc1}`, audio),
			direct('ts,mpegts,m2ts', `h264,hevc,mpeg2video${vc1}`, audio),
			direct('mpg,mpeg,vob', 'mpeg1video,mpeg2video', 'ac3,mp2,mp3'),
			direct('avi', 'h264', 'aac,ac3,mp3,mp2'),
			direct('webm', `vp8,vp9${av1}`, 'vorbis,opus'),
		],
		// AC3 primero: es lo que mejor pasa a una barra de sonido por HDMI u óptico
		TranscodingProfiles: [{
			Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts',
			VideoCodec: 'h264,hevc', AudioCodec: 'ac3,eac3,aac,mp3', MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: false,
		}],
		CodecProfiles: [
			codec('h264', cond('EqualsAny', 'VideoProfile', 'high|main|baseline|constrained baseline'), cond('EqualsAny', 'VideoRangeType', 'SDR'), cond('LessThanEqual', 'VideoLevel', uhd ? 51 : 42)),
			codec('hevc', cond('EqualsAny', 'VideoProfile', 'main|main 10'), cond('EqualsAny', 'VideoRangeType', HDR + DV), cond('LessThanEqual', 'VideoLevel', uhd8k ? 183 : uhd ? 153 : 123)),
			codec('vp9', cond('EqualsAny', 'VideoRangeType', HDR)),
			codec('av1', cond('EqualsAny', 'VideoProfile', 'main'), cond('EqualsAny', 'VideoRangeType', HDR + DV), cond('LessThanEqual', 'VideoLevel', uhd8k ? 17 : 15)),
			codec(undefined, cond('LessThanEqual', 'Width', width), cond('LessThanEqual', 'Height', height)),
			{ Type: 'VideoAudio', Conditions: [cond('LessThanEqual', 'AudioChannels', 6)] },
		],
		// Los de texto los dibuja la app; los de imagen (PGS, DVD) los incrusta el servidor
		SubtitleProfiles: ['vtt', 'ass', 'ssa'].map(Format => ({ Format, Method: 'External' })),
	}
}

export const buildProfile = () => profileFor(tv)
