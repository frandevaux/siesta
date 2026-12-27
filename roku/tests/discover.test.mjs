import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { network } from './network.mjs'
import { launch } from './sim.mjs'

let net, app
afterEach(async () => {
	await app?.close()
	await net?.close()
	assert.deepEqual(app.log.filter(l => /Falla en|CRASH|BRIGHTSCRIPT: ERROR: (?!ReadAsciiFile|ParseJSON)/.test(l)), [])
})
const lan = n => `192.168.1.${n}:8096`
const scanned = () => app.until('recorre toda la red', () => new Set(net.asked).size >= 254, 40000)

test('encuentra un servidor que no contesta la difusión y se conecta con OK', async () => {
	net = await network({ [lan(50)]: { id: 'a', name: 'Casa' }, [lan(60)]: { text: '<html>otra cosa</html>' } })
	app = await launch({ network: net })
	await app.sees('Buscando servidores en tu red…')
	await app.sees(`Casa  ·  ${lan(50)}`, 30000)
	await app.sees('Elegí tu servidor o escribí su dirección.')
	await scanned()
	assert.deepEqual(net.shouts, ['Who is JellyfinServer?'])
	assert.ok(net.asked.every(h => /^192\.168\.1\.\d+:8096$/.test(h)))
	assert.ok(net.most <= 25, `${net.most} pedidos a la vez`)
	assert.equal(app.texts.filter(t => t.includes('192.168.1.')).length, 2) // el servidor y el ejemplo del campo
	await app.press('OK')
	await app.sees('123456')
	assert.equal(app.saved('server'), `http://${lan(50)}`)
})

test('difusión: varias respuestas, una repetida y otra con una dirección que no anda', async () => {
	net = await network(
		{ [lan(5)]: { id: 'a', name: 'Casa' }, [lan(20)]: { id: 'b', name: 'Oficina', delay: 200 }, '192.168.1.90:9000': { id: 'c', name: 'Otro puerto' } },
		// Un servidor en Docker anuncia su dirección interna, donde no se llega
		[{ Address: 'http://172.17.0.2:8096', Id: 'b', Name: 'Oficina' }, 'basura', { Address: 'http://192.168.1.90:9000/', Id: 'c', Name: 'Otro puerto' }, { Address: `http://${lan(5)}`, Id: 'a', Name: 'Casa' }]
	)
	app = await launch({ network: net })
	for (const s of [`Casa  ·  ${lan(5)}`, `Oficina  ·  ${lan(20)}`, 'Otro puerto  ·  192.168.1.90:9000']) await app.sees(s, 30000)
	await scanned()
	assert.equal(app.texts.filter(t => t.startsWith('Casa')).length, 1)
})

test('sin servidores deja escribir la dirección', async () => {
	net = await network({})
	app = await launch({ network: net })
	await app.sees('Buscando servidores en tu red…')
	await app.sees('Escribí la dirección de tu servidor. El puerto es opcional.', 40000)
	await scanned()
})
