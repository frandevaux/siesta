import test from 'node:test'
import assert from 'node:assert/strict'
import { clock, inOrder, leastSeenFirst, markShown, parseItem, pickFeatured, recent, reshuffle, runtime, shiftLabel } from '../src/models.js'
import { parseAss, parseVtt } from '../src/subtitles.js'
import { buildProfile } from '../src/profile.js'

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

test('destacados: evita lo mostrado y lo empezado, y afloja de a poco si no alcanzan', async () => {
	const seen = new Set(['c'])
	const server = ids => async (unplayed, avoid, limit) => ids.filter(i => !avoid.includes(i) && !(unplayed && seen.has(i))).slice(0, limit).map(Id => ({ Id }))
	const pick = async (ids, o, n) => (await pickFeatured(server(ids), { busy: new Set(), shown: [], now: [], ...o }, n)).map(i => i.Id)
	const all = ['a', 'b', 'c', 'd', 'e', 'f']
	assert.deepEqual(await pick(all, { busy: new Set(['a']), shown: ['b'] }, 3), ['d', 'e', 'f'])
	assert.deepEqual(await pick(all, { busy: new Set(['a']), shown: ['b'] }, 4), ['d', 'e', 'f', 'c'], 'suma lo ya visto')
	assert.deepEqual(await pick(all, { shown: all, now: ['a', 'b'] }, 3), ['c', 'd', 'e'], 'repite, pero no la tanda actual')
	assert.deepEqual(await pick(['a', 'b'], { busy: new Set(['a']), shown: ['a', 'b'], now: ['b'] }, 3), ['b'], 'lo empezado no entra nunca')
	// Aunque el servidor ignore la lista de exclusión
	assert.deepEqual((await pickFeatured(async () => [{ Id: 'a' }, { Id: 'b' }], { busy: new Set(['a']), shown: [], now: [] }, 2)).map(i => i.Id), ['b'])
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
