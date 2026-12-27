import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tvOrder } from '../src/video.js'
import { profileFor } from '../src/profile.js'
import { KEYS } from '../src/tv.js'
import { samsungModule } from '../tools/share.mjs'
import { t, setLanguage } from '../../lg/src/texts.js'
import { prefix } from '../../lg/src/servers.js'
import { tv } from '../src/tv.js'
import { fileURLToPath } from 'node:url'

const YEARS = [[5.5, 2020], [6, 2021], [6.5, 2022], [7, 2023], [8, 2024], [9, 2025], [10, 2026]]
const PANELS = [{ uhd: false, uhd8k: false }, { uhd: true, uhd8k: false }, { uhd: true, uhd8k: true }]
const profile = (version, panel = PANELS[1]) => profileFor({ version, ...panel })
const direct = (p, container) => p.DirectPlayProfiles.find(d => d.Container.split(',').includes(container))
const limit = (p, codec, property) => p.CodecProfiles.find(c => c.Codec === codec && c.Conditions.some(x => x.Property === property)).Conditions.find(x => x.Property === property).Value

test('perfil: ningún año ofrece DTS, TrueHD, FLAC ni Dolby Vision sin capa HDR', () => {
	for (const [version, year] of YEARS) for (const panel of PANELS) {
		const p = profile(version, panel)
		assert.doesNotMatch(JSON.stringify(p), /dts|dca|truehd|flac/i, String(year))
		for (const codec of ['hevc', 'av1']) {
			const ranges = limit(p, codec, 'VideoRangeType').split('|')
			assert.ok(!ranges.includes('DOVI'), String(year))
			for (const r of ['HDR10', 'HDR10Plus', 'HLG', 'DOVIWithHDR10', 'DOVIWithEL']) assert.ok(ranges.includes(r), `${year} ${r}`)
		}
		assert.equal(limit(p, 'h264', 'VideoRangeType'), 'SDR')
	}
})
test('perfil: AV1 en todas menos en las Full HD de 2020', () => {
	const has = p => direct(p, 'mkv').VideoCodec.split(',').includes('av1')
	assert.ok(!has(profile(5.5, PANELS[0])))
	assert.ok(has(profile(5.5, PANELS[1])))
	assert.ok(has(profile(6, PANELS[0])))
})
test('perfil: VC-1 hasta 2024', () => {
	for (const [version] of YEARS) assert.equal(/vc1/.test(direct(profile(version), 'mkv').VideoCodec), version < 9, String(version))
})
test('perfil: tamaño y niveles según el panel', () => {
	const got = PANELS.map(panel => { const p = profile(8, panel); return [limit(p, undefined, 'Width'), limit(p, undefined, 'Height'), limit(p, 'h264', 'VideoLevel'), limit(p, 'hevc', 'VideoLevel')].join() })
	assert.deepEqual(got, ['1920,1080,42,123', '3840,2160,51,153', '7680,4320,51,183'])
})
test('perfil: Jellyfin rechaza las listas de más de 40 caracteres en las conversiones', () => {
	for (const t of profile(8).TranscodingProfiles) for (const list of [t.AudioCodec, t.VideoCodec]) assert.ok(list.length <= 40, list)
	assert.equal(profile(8).TranscodingProfiles[0].Protocol, 'hls')
})

test('teclas: Volver, Listo, Cancelar y las multimedia de Samsung', () => {
	assert.deepEqual([10009, 65376, 65385, 10252, 415, 19, 413, 412, 417].map(k => KEYS[k]), ['back', 'ok', 'back', 'playpause', 'play', 'pause', 'stop', 'rewind', 'forward'])
	assert.equal(KEYS[461], undefined, 'la de LG no')
	assert.equal(KEYS[10182], undefined, 'Salir es de la tele')
})

test('audio: AVPlay usa el orden del archivo, salvo que los idiomas digan otra cosa', () => {
	const audio = [{ language: 'eng' }, { language: 'spa', main: true }]
	const tracks = (...l) => l.map(language => ({ language }))
	assert.deepEqual(tvOrder(audio, tracks('', '')), audio)
	assert.deepEqual(tvOrder(audio, tracks('en', 'es')), audio)
	assert.deepEqual(tvOrder(audio, tracks('es', 'en')), [audio[1], audio[0]])
})

test('textos: los de LG más los propios, en los dos idiomas', () => {
	for (const [code, exit, home] of [['es', '¿Salir de Siesta?', 'Inicio'], ['en', 'Exit Siesta?', 'Home']]) {
		setLanguage(code)
		assert.equal(t('exit_ask'), exit)
		assert.equal(t('tab_home'), home)
	}
})

test('se comparte todo con LG menos lo propio de la tele', () => {
	const main = fileURLToPath(new URL('../../lg/src/main.js', import.meta.url))
	for (const f of ['tv.js', 'player.js', 'profile.js', 'video.js', 'settings.js', 'texts/es.js', 'texts/en.js']) assert.ok(samsungModule(`./${f}`, main), f)
	for (const f of ['api.js', 'login.js', 'servers.js', 'dom.js', 'subtitles.js']) assert.equal(samsungModule(`./${f}`, main), null, f)
	assert.equal(samsungModule('./player.js', fileURLToPath(new URL('../src/x.js', import.meta.url))), null)
	tv.ip = '192.168.1.7'
	assert.equal(prefix(), '192.168.1.', 'servers.js usa la tele de Samsung')
})

test('config.xml: identificadores válidos, versión y permisos mínimos', () => {
	const xml = readFileSync(new URL('../app/config.xml', import.meta.url), 'utf8')
	const [, id, pkg, required] = /<tizen:application id="([^"]+)" package="([^"]+)" required_version="([^"]+)"/.exec(xml)
	assert.match(pkg, /^[0-9a-zA-Z]{10}$/)
	assert.match(id, new RegExp(`^${pkg}\\.[0-9a-zA-Z]+$`))
	assert.equal(required, '5.5')
	assert.equal(/<widget[^>]* version="([^"]+)"/.exec(xml)[1], JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
	assert.deepEqual([...xml.matchAll(/privilege name="([^"]+)"/g)].map(m => m[1].split('/').pop()), ['internet', 'tv.inputdevice', 'productinfo', 'network.public'])
})
