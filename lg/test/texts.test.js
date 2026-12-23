// Vale para cualquier idioma que se agregue en src/texts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { parseItem, runtime, shiftLabel } from '../src/models.js'
import { decimal, language, setLanguage, t } from '../src/texts.js'

const all = {}
for (const f of readdirSync('src/texts')) all[f.slice(0, -3)] = (await import(`../src/texts/${f}`)).default
const { en } = all
const slots = s => (s.match(/\{\d\}/g) || []).sort().join()

for (const [code, texts] of Object.entries(all)) test(`${code}: mismas claves y datos que el inglés`, () => {
	assert.deepEqual(Object.keys(texts), Object.keys(en))
	for (const k in en) {
		assert.ok(texts[k].trim(), k)
		assert.equal(slots(texts[k]), slots(en[k]), k)
	}
	setLanguage(code)
	assert.equal(language, code, 'está dado de alta en texts.js')
})

test('el código usa todos los textos y ninguno que no exista', () => {
	const code = readdirSync('src').filter(f => f.endsWith('.js')).map(f => readFileSync(`src/${f}`, 'utf8')).join('\n')
	for (const k in en) assert.ok(code.includes(`'${k}'`), `sin usar: ${k}`)
	for (const [, k] of code.matchAll(/\bt\('(\w+)'/g)) assert.ok(k in en, `no existe: ${k}`)
})

test('español en cualquiera de sus variantes; todo lo demás, en inglés', () => {
	for (const c of ['es', 'es-AR', 'es-419', 'ES_mx']) { setLanguage(c); assert.equal(language, 'es', c) }
	for (const c of ['en-US', 'pt-BR', 'est', 'constructor', '', undefined]) { setLanguage(c); assert.equal(language, 'en', String(c)) }
})

test('números, duraciones y códigos según el idioma', () => {
	const season = { Id: 't', Type: 'Season', IndexNumber: 4, SeriesName: 'Lost' }
	const look = () => [decimal('7.2'), shiftLabel(-500), shiftLabel(0), runtime(4800000), runtime(7200000), t('critics', 94), parseItem(season).label, parseItem({ Id: 'e', Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 2 }).episodeCode]
	setLanguage('en')
	assert.deepEqual(look(), ['7.2', '−0.5 s', 'no offset', '1 h 20 min', '2 h', '94%', 'S4 · Lost', 'S1 E2'])
	setLanguage('es')
	assert.deepEqual(look(), ['7,2', '−0,5 s', 'sin corrección', '1 h 20 min', '2 h', '94 %', 'T4 · Lost', 'T1 E2'])
})

test('webOS: título y descripción en cada idioma', () => {
	const read = f => JSON.parse(readFileSync(f, 'utf8'))
	const main = read('app/appinfo.json'), es = read('app/resources/es/appinfo.json')
	assert.equal(main.appDescription, 'Lightweight client for Jellyfin')
	assert.deepEqual(es, { title: 'Siesta', appDescription: 'Cliente liviano para Jellyfin' })
})
