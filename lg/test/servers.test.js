import test from 'node:test'
import assert from 'node:assert/strict'
import { candidates, prefix } from '../src/servers.js'
import { tv } from '../src/tv.js'

const net = '192.168.1.'

test('completa la red y el puerto', () => {
	assert.deepEqual(candidates('40', net), ['http://192.168.1.40:8096', 'http://192.168.1.40'])
	assert.deepEqual(candidates('192.168.1.40', net), ['http://192.168.1.40:8096', 'http://192.168.1.40'])
	assert.deepEqual(candidates('10.0.0.2/jellyfin/', net), ['http://10.0.0.2:8096/jellyfin', 'http://10.0.0.2/jellyfin'])
})
test('respeta lo que se escribió completo', () => {
	assert.deepEqual(candidates(' https://tele.example.com/ ', net), ['https://tele.example.com'])
	assert.deepEqual(candidates('192.168.1.40:8920', net), ['http://192.168.1.40:8920', 'https://192.168.1.40:8920'])
})
test('con un nombre prueba primero la conexión segura', () => {
	assert.deepEqual(candidates('tele.example.com', net), ['https://tele.example.com', 'http://tele.example.com', 'http://tele.example.com:8096'])
})
test('sin conocer la red, un número no se completa', () => {
	assert.equal(candidates('40', null)[0], 'https://40')
	assert.equal(candidates('300', net)[0], 'https://300')
	assert.deepEqual(candidates('  ', net), [])
})
test('solo se recorre una red privada', () => {
	for (const [ip, want] of [['192.168.1.7', net], ['10.1.2.3', '10.1.2.'], ['8.8.8.8', null], ['', null]]) { tv.ip = ip; assert.equal(prefix(), want) }
})
