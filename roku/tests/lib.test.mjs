// La lógica que no depende del aparato, corrida en BrightScript. Los casos son los de las otras versiones.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { call } from './lib.mjs'

const each = async (cases, name) => {
	const got = await call(cases.map(([args]) => [name, ...args]))
	cases.forEach(([args, want], i) => assert.deepEqual(got[i], want, `${name}(${JSON.stringify(args)})`))
}

test('textos: los mismos en los dos idiomas, con los mismos datos', async () => {
	const [en, es] = await call([['texts_en'], ['texts_es']])
	assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort())
	const marks = s => (s.match(/\{\d\}/g) ?? []).sort().join()
	for (const k of Object.keys(en)) assert.equal(marks(en[k]), marks(es[k]), k)
	const used = fs.readdirSync(new URL('../app', import.meta.url), { recursive: true }).filter(f => f.endsWith('.bs')).map(f => fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8')).join('\n')
	for (const [, k] of used.matchAll(/\bt\("(\w+)"/g)) assert.ok(en[k], `falta el texto ${k}`)
	for (const k of Object.keys(en)) assert.ok(used.includes(`"${k}"`), `nadie usa el texto ${k}`)
})

test('direcciones para probar', async () => {
	const net = '192.168.1.'
	await each([
		[['40', net], ['http://192.168.1.40:8096', 'http://192.168.1.40']],
		[['192.168.1.50', net], ['http://192.168.1.50:8096', 'http://192.168.1.50']],
		[['10.0.0.2/jellyfin/', net], ['http://10.0.0.2:8096/jellyfin', 'http://10.0.0.2/jellyfin']],
		[[' https://tele.example.com/ ', net], ['https://tele.example.com']],
		[['192.168.1.50:8920', net], ['http://192.168.1.50:8920', 'https://192.168.1.50:8920']],
		[['tele.example.com', net], ['https://tele.example.com', 'http://tele.example.com', 'http://tele.example.com:8096']],
		[['  ', net], []]
	], 'candidates')
	await each([[['192.168.1.7'], net], [['10.1.2.3'], '10.1.2.'], [['172.20.1.3'], '172.20.1.'], [['8.8.8.8'], ''], [[''], '']], 'networkPrefix')
})

test('idioma de una pista', async () => {
	await each([
		...['Latino - Dolby Digital 5.1', 'Español (Latinoamérica)', 'Spanish (Latin America)', 'LATAM', 'Español LA', 'Español México'].map(t => [['spa', t], 'es-419']),
		...['es-419', 'es-MX', 'es_AR'].map(l => [[l, 'Español'], 'es-419']),
		...['Castellano', 'Español (España)', 'European Spanish'].map(t => [['spa', t], 'es-ES']),
		[['es-ES', 'Español'], 'es-ES'], [['spa', 'Comentarios de la película'], 'es'], [['und', 'Latino'], 'es-419'], [['lat', 'Latino'], 'es-419'], [['eng', 'Latino'], 'eng'], [[null, 'Pista 1'], null]
	], 'spokenLanguage')
})

test('mejor pista en un idioma', async () => {
	const T = (language, title, forced = false) => ({ language, title, forced })
	const en = T('eng', 'English'), es = T('spa', 'Castellano'), la = T('spa', 'Latino'), any = T('spa', 'Español')
	const cases = [
		[[en, es, any, la], 'es-419', 'Latino'], [[en, es, any], 'es-419', 'Español'], [[en, es], 'es-419', 'Castellano'], [[en], 'es-419'], [[la, any, es], 'es-ES', 'Castellano'], [[en, es, la], 'es', 'Castellano'], [[la, en], 'en', 'English'], [[la], ''], [[la], null],
		[[T('spa', 'Latino', true), T('spa', 'Español')], 'es-419', 'Español'], [[T('spa', 'Latino forzados'), T('spa', 'Latino completos')], 'es-419', 'Latino completos'], [[T('spa', 'Comentarios latino'), T('spa', 'Latino')], 'es-419', 'Latino'], [[T('spa', 'Latino', true)], 'es-419', 'Latino']
	]
	const got = await call(cases.map(([tracks, wanted]) => ['inLanguage', tracks, wanted]))
	cases.forEach(([, , want], i) => assert.equal(got[i]?.title, want, `caso ${i}`))
})

test('pista de audio de Roku: solo si se la reconoce', async () => {
	const a = (index, language) => ({ index, language }), r = (Track, Language) => ({ Track, Language })
	await each([
		[[[a(1, 'eng'), a(2, 'spa')], 2, [r('x1', 'eng'), r('x2', 'spa')]], 'x2'],
		[[[a(1, 'eng'), a(2, 'spa')], 2, [r('x1', 'spa'), r('x2', 'eng')]], 'x1'], // otro orden: vale el idioma
		[[[a(1, 'eng'), a(2, 'eng')], 2, [r('x1', 'eng'), r('x2', 'eng')]], 'x2'],
		[[[a(1, 'eng'), a(2, 'eng'), a(3, 'spa')], 2, [r('x1', 'eng'), r('x2', 'spa')]], null],
		[[[a(1, 'eng')], 1, []], null]
	], 'audioTrackId')
})

test('subtítulos VTT, SRT y ASS', async () => {
	const [vtt, srt, ass] = await call([
		['parseSubtitles', 'WEBVTT\r\n\r\n1\r\n00:00:01.500 --> 00:00:03.000 line:10%\r\n<i>Hola</i> &amp;\r\nvos\r\n\r\n01:02.000 --> 01:03.000\r\nChau'],
		['parseSubtitles', '1\n01:00:00,250 --> 01:00:01,000\nTarde\n'],
		['parseSubtitles', '[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:02.00,0:00:04.50,D,{\\an8\\i1}Hola, vos{\\i0}\\Nchau\nDialogue: 0,0:00:05.00,0:00:06.00,D,{\\p1}m 0 0 l 1 1']
	])
	assert.deepEqual(vtt, [{ start: 1500, finish: 3000, text: 'Hola &\nvos', top: true }, { start: 62000, finish: 63000, text: 'Chau', top: false }])
	assert.deepEqual(srt, [{ start: 3600250, finish: 3601000, text: 'Tarde', top: false }])
	assert.deepEqual(ass, [{ start: 2000, finish: 4500, text: 'Hola, vos\nchau', top: true }])
	await each([[[vtt, 1499], { bottom: '', top: '' }], [[vtt, 1500], { bottom: '', top: 'Hola &\nvos' }], [[vtt, 3000], { bottom: '', top: '' }], [[vtt, 62500], { bottom: 'Chau', top: '' }]], 'cuesAt')
})

const caps = { audio: ['aac', 'ac3', 'eac3', 'mp3', 'dts', 'flac', 'opus', 'vorbis'], wide: ['ac3', 'eac3'], surround: true, uhd: true, hdr10: true, hlg: true, dolbyVision: true, h264level: 51, hevclevel: 153, vp9: true, av1level: 13, mpeg2: true }
test('perfil: lo que acepta el aparato, sin listas que Jellyfin rechace', async () => {
	const basic = { audio: [], wide: [], surround: false, uhd: false, hdr10: false, hlg: false, dolbyVision: false, h264level: 41, hevclevel: 0, vp9: false, av1level: 0, mpeg2: false }
	const [full, small] = await call([['buildProfile', caps], ['buildProfile', basic]])
	for (const p of [full, small]) for (const t of p.TranscodingProfiles) for (const k of ['VideoCodec', 'AudioCodec']) assert.ok(t[k].length > 0 && t[k].length <= 40, t[k])
	assert.equal(full.TranscodingProfiles[0].AudioCodec, 'ac3,eac3,aac,mp3')
	assert.deepEqual(full.TranscodingProfiles.map(t => [t.Container, t.VideoCodec]), [['ts', 'h264'], ['mp4', 'hevc']])
	const range = p => p.CodecProfiles.find(c => c.Codec === 'hevc')?.Conditions.find(c => c.Property === 'VideoRangeType').Value.split('|')
	assert.ok(range(full).includes('DOVI') && range(full).includes('HDR10') && range(full).includes('SDR'))
	assert.equal(small.DirectPlayProfiles[0].VideoCodec, 'h264')
	assert.equal(small.TranscodingProfiles.length, 1)
	assert.ok(!JSON.stringify(small).includes('dts'))
	assert.equal(small.TranscodingProfiles[0].AudioCodec, 'aac')
	const narrow = full.CodecProfiles.find(c => c.Type === 'VideoAudio')
	assert.ok(!narrow.Codec.split(',').includes('ac3') && narrow.Codec.split(',').includes('aac'))
})

test('títulos: episodios, temporadas, crítica y tiempos', async () => {
	const season = { Id: 't', Name: 'Season 4', Type: 'Season', IndexNumber: 4, SeriesId: 's', SeriesName: 'Lost', SeriesPrimaryImageTag: 'p' }
	const [e, s, own, special, zero, none, a, b, c, d, z, plus, minus] = await call([
		['parseItem', { Id: 'e', Type: 'Episode', Name: 'x', SeriesId: 's', SeriesPrimaryImageTag: 't', ParentIndexNumber: 1, IndexNumber: 2, ImageTags: { Primary: 'p' }, RunTimeTicks: 72000000000 }],
		['parseItem', season], ['parseItem', { ...season, ImageTags: { Primary: 'propio' } }], ['parseItem', { ...season, IndexNumber: 0 }],
		['parseItem', { Id: 'a', CriticRating: 0 }], ['parseItem', { Id: 'a' }],
		['timeText', 3725000], ['timeText', 65000], ['runtime', 7500000], ['runtime', 3600000], ['shiftLabel', 0], ['shiftLabel', 500], ['shiftLabel', -100]
	])
	assert.deepEqual([e.episodecode, e.poster, e.landscape, e.runtimems ?? e.runtimeMs], ['T1 E2', 's/Primary/t', 'e/Primary/p', 7200000])
	assert.deepEqual([s.label, s.poster, own.poster, special.label], ['T4 · Lost', 's/Primary/p', 't/Primary/propio', 'Lost'])
	assert.deepEqual([zero.critics, none.critics], [0, null])
	assert.deepEqual([a, b, c, d, z, plus, minus], ['1:02:05', '1:05', '2 h 5 min', '1 h', 'sin corrección', '+0,5 s', '−0,1 s'])
})

test('mezclas y destacados', async () => {
	const raw = ids => ids.map(Id => ({ Id }))
	const mixed = await call(Array.from({ length: 30 }, () => ['reshuffle', ['a', 'b', 'c', 'd'], 'b']))
	for (const m of mixed) { assert.deepEqual([...m].sort(), ['a', 'b', 'c', 'd']); assert.notEqual(m[0], 'b') }
	const pick = (movies, series, skip, shown, n) => ['pickFeatured', [raw(movies), raw(series)], Object.fromEntries(skip.map(k => [k, true])), shown, n]
	const [r, o, m, ...p] = await call([
		['recent', ['a', 'b', 'c'], 'c', 12], ['inOrder', raw(['a', 'b']), ['b', 'a']], ['markShown', ['a', 'b', 'c'], ['x', 'b'], 9],
		pick(['a', 'b', 'c'], ['X', 'Y'], [], [], 9), pick(['a', 'b', 'c'], ['X', 'Y'], [], ['a', 'X'], 9), pick(['a', 'b', 'c'], ['X', 'Y'], [], [], 3)
	])
	assert.deepEqual([r, o.map(i => i.Id), m], [['c', 'a', 'b'], ['b', 'a'], ['a', 'c', 'b', 'x']])
	assert.deepEqual(p.map(l => l.map(i => i.Id).join('')), ['aXbYc', 'bYcXa', 'aXb'])
})

test('temporadas: dónde se para la fila de episodios', async () => {
	const ep = (season, n, played = false) => ({ id: `${season}-${n}`, season, played })
	const all = [ep(1, 1, true), ep(1, 2), ep(2, 1, true), ep(2, 2), ep(2, 3), ep(3, 1, true), ep(0, 1)]
	await each([[[all, all[1], null], 1], [[all, null, null], 0], [[[], null, 2], 0], [[all, all[1], 2], 3], [[all, all[4], 2], 4], [[all, all[1], 3], 5], [[all, all[1], 0], 6], [[all, all[1], 9], 1]], 'startOf')
})
