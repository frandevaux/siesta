// Llama funciones de app/lib desde Node: arma un canal mínimo que las corre en el simulador y devuelve lo que dieron.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const brs = createRequire(import.meta.url)('brs-node')
const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist/app/lib')

/** calls: [[función, ...argumentos], ...]. Devuelve los resultados en el mismo orden, con las claves en minúsculas. */
export async function call(calls, locale = 'es_MX') {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siesta-lib-'))
	fs.mkdirSync(path.join(dir, 'source'))
	for (const file of fs.readdirSync(lib, { recursive: true })) if (file.endsWith('.brs')) fs.copyFileSync(path.join(lib, file), path.join(dir, 'source', path.basename(file)))
	fs.copyFileSync(path.join(lib, '../source/bslib.brs'), path.join(dir, 'source/bslib.brs'))
	fs.writeFileSync(path.join(dir, 'manifest'), 'title=Pruebas\nmajor_version=1\nminor_version=0\nbuild_version=0\n')
	const lines = calls.map(([name, ...args], i) => `    a = parseJson(readAsciiFile("pkg:/args.json"))[${i}]\n    results.push(${name}(${args.map((_, n) => `a[${n}]`).join(', ')}))`)
	fs.writeFileSync(path.join(dir, 'args.json'), JSON.stringify(calls.map(c => c.slice(1))))
	fs.writeFileSync(path.join(dir, 'source/main.brs'), `sub main()\n    results = []\n${lines.join('\n')}\n    for each r in results\n        print "@@" + formatJson({ r: r })\n    end for\nend sub\n`)
	const payload = await brs.createPayloadFromFiles([], { developerId: 'pruebas', locale, assets: new ArrayBuffer(0) }, undefined, dir)
	let out = ''
	brs.subscribeHost('lib', (event, data) => { if (event === 'message' && typeof data === 'string') out += data.replace(/^print,/, '') + '\n' })
	await brs.executeApp(payload)
	brs.unsubscribeHost('lib')
	fs.rmSync(dir, { recursive: true, force: true })
	const results = out.split('\n').filter(l => l.startsWith('@@')).map(l => JSON.parse(l.slice(2)).r)
	if (results.length !== calls.length) throw new Error(out)
	return results
}
