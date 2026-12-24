// Los mismos casos que LanguagesTests.kt
import test from 'node:test'
import assert from 'node:assert/strict'
import { CASTILIAN, inLanguage, LATIN, sameLanguage, spokenLanguage, tvOrder } from '../src/languages.js'

const T = (language, title, forced = false) => ({ language, title, forced })
const pick = (wanted, ...tracks) => (inLanguage(tracks, wanted) || { title: null }).title

test('reconoce el mismo idioma en dos y tres letras', () => {
	assert.ok(sameLanguage('spa', 'es'))
	assert.ok(sameLanguage('es-MX', 'es'))
	assert.ok(!sameLanguage('eng', 'es'))
	assert.ok(!sameLanguage(null, 'es'))
	assert.ok(!sameLanguage('', ''))
})

test('distingue el español latino por código o por título', () => {
	for (const t of ['Latino - Dolby Digital 5.1', 'Español (Latinoamérica)', 'Spanish (Latin America)', 'LATAM', 'Español LA', 'Español México']) assert.equal(spokenLanguage('spa', t), LATIN, t)
	for (const l of ['es-419', 'es-MX', 'es_AR']) assert.equal(spokenLanguage(l, 'Español'), LATIN, l)
	for (const t of ['Castellano', 'Español (España)', 'European Spanish']) assert.equal(spokenLanguage('spa', t), CASTILIAN, t)
	assert.equal(spokenLanguage('es-ES', 'Español'), CASTILIAN)
	assert.equal(spokenLanguage('spa', 'Comentarios de la película'), 'es')
	assert.equal(spokenLanguage('und', 'Latino'), LATIN)
	assert.equal(spokenLanguage('lat', 'Latino'), LATIN)
	assert.equal(spokenLanguage('eng', 'Latino'), 'eng')
	assert.equal(spokenLanguage(null, 'Pista 1'), null)
})

test('prefiere el latino y si no está usa otro español', () => {
	const en = T('eng', 'English'), es = T('spa', 'Castellano'), la = T('spa', 'Latino'), any = T('spa', 'Español')
	assert.equal(pick(LATIN, en, es, any, la), 'Latino')
	assert.equal(pick(LATIN, en, es, any), 'Español')
	assert.equal(pick(LATIN, en, es), 'Castellano')
	assert.equal(pick(LATIN, en), null)
	assert.equal(pick(CASTILIAN, la, any, es), 'Castellano')
	assert.equal(pick('es', en, es, la), 'Castellano')
	assert.equal(pick('en', la, en), 'English')
	assert.equal(pick('', la), null)
	assert.equal(pick(null, la), null)
})

test('las pistas completas van antes que las forzadas y las comentadas', () => {
	assert.equal(pick(LATIN, T('spa', 'Latino', true), T('spa', 'Español')), 'Español')
	assert.equal(pick(LATIN, T('spa', 'Latino forzados'), T('spa', 'Latino completos')), 'Latino completos')
	assert.equal(pick(LATIN, T('spa', 'Comentarios latino'), T('spa', 'Latino')), 'Latino')
	assert.equal(pick(LATIN, T('spa', 'Latino', true)), 'Latino')
})

test('pistas de audio en el orden de la tele: la predeterminada va primero', () => {
	const file = (...list) => list.map(([language, main = false], index) => ({ index, language, main }))
	const order = (audio, ...tv) => tvOrder(audio, tv.map(language => ({ language }))).map(a => a.index).join()
	// Lo que informó una LG con webOS 26
	assert.equal(order(file(['eng'], ['spa', true]), 'es', 'en'), '1,0')
	assert.equal(order(file(['eng'], ['jpn', true]), 'ja', 'en'), '1,0')
	assert.equal(order(file(['eng', true], ['jpn']), 'en', 'ja'), '0,1')
	assert.equal(order(file(['spa', true], ['eng', true]), 'es', 'en'), '0,1')
	assert.equal(order(file(['eng'], ['eng'], ['eng']), 'en', 'en', 'en'), '0,1,2')
	// Mismo idioma: el idioma no alcanza para distinguirlas
	assert.equal(order(file(['eng'], ['eng'], ['eng', true]), 'en', 'en', 'en'), '2,0,1')
	// Una tele que respete el orden del archivo
	assert.equal(order(file(['eng'], ['spa', true]), 'en', 'es'), '0,1')
	assert.equal(order(file([null], ['spa', true]), '', ''), '1,0')
})
