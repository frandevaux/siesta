import test from 'node:test'
import assert from 'node:assert/strict'
import { clock, inOrder, leastSeenFirst, markShown, parseItem, alternate, pickFeatured, recent, reshuffle, runtime, shiftLabel, startOf, topShade } from '../src/models.js'
import { parseAss, parseVtt } from '../src/subtitles.js'
import { buildProfile } from '../src/profile.js'
import { setLanguage } from '../src/texts.js'

setLanguage('es')

test('mezcla sin perder ni repetir, y no arranca con el último', () => {
	const all = ['a', 'b', 'c', 'd']
	for (let i = 0; i < 200; i++) {
		const mixed = reshuffle(all, 'b')
		assert.deepEqual(mixed.slice().sort(), all)
		assert.notEqual(mixed[0], 'b')
	}
	assert.deepEqual(reshuffle(['a'], 'a'), ['a'])
})

test('mezclas recientes: la última primero, sin repetir y con límite', () => {
	assert.deepEqual(recent(['a', 'b', 'c'], 'c'), ['c', 'a', 'b'])
	assert.equal(recent(Array.from({ length: 12 }, (_, i) => `${i}`), 'x').length, 12)
	assert.deepEqual(inOrder([{ Id: 'a' }, { Id: 'b' }], ['b', 'a']).map(i => i.Id), ['b', 'a'])
})

test('destacados: una película y una serie por vez', () => {
	assert.deepEqual(alternate([1, 2, 3, 4], [10, 20]), [1, 10, 2, 20, 3, 4])
	assert.deepEqual(alternate([], [10]), [10])
	const raw = ids => ids.map(Id => ({ Id }))
	const pick = (m, s, o, n = 9) => pickFeatured([raw(m), raw(s)], { skip: new Set(), shown: [], ...o }, n).map(i => i.Id).join('')
	assert.equal(pick(['a', 'b', 'c'], ['X', 'Y']), 'aXbYc')
	assert.equal(pick(['a', 'b', 'c'], ['X', 'Y'], { skip: new Set(['X', 'a']) }), 'bYc', 'lo salteado no corta la alternancia')
	assert.equal(pick(['a', 'b', 'c'], ['X', 'Y'], { shown: ['a', 'X'] }), 'bYcXa', 'de cada tipo, lo ya mostrado va al final')
	assert.equal(pick(['a', 'b', 'c', 'd'], ['X', 'Y', 'Z'], { shown: ['X', 'Y', 'Z'] }, 6), 'aZbYcX', 'con todas las series ya mostradas, vuelven desde la más vieja')
	assert.equal(pick(['a', 'b', 'c'], ['X', 'Y'], {}, 3), 'aXb')
})

test('destacados: con pocos títulos, cada apertura la encabeza otro', () => {
	assert.deepEqual(markShown(['a', 'b', 'c'], ['x', 'b'], 9), ['a', 'c', 'b', 'x'])
	assert.deepEqual(markShown([], ['x'], 9), ['x'])
	assert.equal(markShown(['a', 'b', 'c'], ['x'], 3).length, 3)
	assert.deepEqual(leastSeenFirst([{ Id: 'a' }, { Id: 'b' }, { Id: 'nuevo' }], ['a', 'b']).map(i => i.Id), ['nuevo', 'b', 'a'])
	let shown = [], tanda = ['a', 'b', 'c', 'd']
	const first = []
	for (let i = 0; i < 8; i++) {
		first.push(tanda[0])
		shown = markShown(tanda, shown, 60)
		tanda = leastSeenFirst(reshuffle(tanda).map(Id => ({ Id })), shown).map(i => i.Id)
	}
	assert.equal(first.join(''), 'abcdabcd')
})

test('corrección de subtítulos', () => {
	assert.equal(shiftLabel(0), 'sin corrección')
	assert.equal(shiftLabel(500), '+0,5 s')
	assert.equal(shiftLabel(-100), '−0,1 s')
})

test('tiempos', () => {
	assert.equal(clock(3725000), '1:02:05')
	assert.equal(clock(65000), '1:05')
	assert.equal(runtime(7500000), '2 h 5 min')
	assert.equal(runtime(3600000), '1 h')
})

test('episodio: código, póster de la serie y fotograma propio', () => {
	const e = parseItem({ Id: 'e', Type: 'Episode', Name: 'x', SeriesId: 's', SeriesPrimaryImageTag: 't', ParentIndexNumber: 1, IndexNumber: 2, ImageTags: { Primary: 'p' } })
	assert.equal(e.episodeCode, 'T1 E2')
	assert.deepEqual(e.poster, { itemId: 's', type: 'Primary', tag: 't' })
	assert.equal(e.landscape.itemId, 'e')
})

test('puntaje de la crítica: redondeado, el cero vale y sin dato queda vacío', () => {
	assert.equal(parseItem({ Id: 'a', CriticRating: 59.6 }).critics, 60)
	assert.equal(parseItem({ Id: 'a', CriticRating: 0 }).critics, 0)
	assert.equal(parseItem({ Id: 'a' }).critics, null)
})

test('VTT: tiempos, estilos permitidos y HTML neutralizado', () => {
	const c = parseVtt('WEBVTT\r\n\r\n1\r\n00:00:01.500 --> 00:00:03.000 line:10%\r\n<i>Hola</i> <img src=x onerror=a()>\r\n1 < 2\r\n\r\n01:02.000 --> 01:03.000\r\nChau')
	assert.equal(c.length, 2)
	assert.deepEqual(c[0], { start: 1500, end: 3000, html: '<i>Hola</i> <br>1 &lt; 2', top: true })
	assert.equal(c[1].start, 62000)
})

test('sombreado de las pestañas: según lo más claro que tienen detrás', () => {
	const grey = (...v) => [].concat(...v.map(n => [n, n, n, 255]))
	assert.equal(topShade(grey(0, 0)), .2)
	assert.equal(topShade(grey(90, 90)), .2)
	assert.ok(Math.abs(topShade(grey(255, 255)) - .8) < 1e-9)
	assert.ok(Math.abs(topShade(grey(153, 153)) - .5) < 1e-9)
	// Un punto brillante suelto no cuenta; una franja clara, sí
	assert.equal(topShade(grey(...Array(19).fill(0), 255)), .2)
	assert.ok(topShade(grey(...Array(16).fill(0), 255, 255, 255, 255)) > .79)
})

test('temporadas: dónde se para la fila de episodios', () => {
	const episode = (season, n, played = false) => ({ id: `${season}-${n}`, season, played })
	const all = [episode(1, 1, true), episode(1, 2), episode(2, 1, true), episode(2, 2), episode(2, 3), episode(3, 1, true), episode(0, 1)]
	assert.equal(startOf(all, all[1], null), 1)
	assert.equal(startOf(all, null, null), 0)
	assert.equal(startOf([], null, 2), 0)
	assert.equal(startOf(all, all[1], 2), 3, 'el primero sin ver')
	assert.equal(startOf(all, all[4], 2), 4, 'el próximo, si está ahí')
	assert.equal(startOf(all, all[1], 3), 5, 'todo visto: el primero')
	assert.equal(startOf(all, all[1], 0), 6, 'los especiales son la temporada 0')
	assert.equal(startOf(all, all[1], 9), 1, 'una temporada que no está')
})

test('temporadas: la tarjeta dice de qué serie es', () => {
	const season = { Id: 't', Name: 'Season 4', Type: 'Season', IndexNumber: 4, SeriesId: 's', SeriesName: 'Lost', SeriesPrimaryImageTag: 'p' }
	assert.equal(parseItem(season).label, 'T4 · Lost')
	assert.deepEqual(parseItem(season).poster, { itemId: 's', type: 'Primary', tag: 'p' })
	assert.equal(parseItem({ ...season, ImageTags: { Primary: 'propio' } }).poster.itemId, 't')
	assert.equal(parseItem({ ...season, IndexNumber: 0 }).label, 'Lost')
	assert.equal(parseItem({ Id: 'm', Name: 'Heat', Type: 'Movie' }).label, 'Heat')
})

test('ASS: comas en el texto, etiquetas, dibujos y posición arriba', () => {
	const c = parseAss('[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:02.00,0:00:04.50,D,{\\an8\\i1}Hola, vos{\\i0}\\Nchau\nDialogue: 0,0:00:05.00,0:00:06.00,D,{\\p1}m 0 0 l 1 1')
	assert.deepEqual(c, [{ start: 2000, end: 4500, html: '<i>Hola, vos</i><br>chau', top: true }])
})

test('perfil: Dolby Vision en MKV solo desde webOS 25, DTS solo si la tele lo acepta', () => {
	const dv = p => p.CodecProfiles.some(c => c.Container === '-mp4,ts')
	assert.ok(dv(buildProfile({ version: 24, dolbyVision: true })))
	assert.ok(!dv(buildProfile({ version: 25, dolbyVision: true })))
	assert.ok(!JSON.stringify(buildProfile({ version: 22 })).includes('dts'))
	assert.ok(JSON.stringify(buildProfile({ version: 23, dts: true })).includes('dts'))
})
