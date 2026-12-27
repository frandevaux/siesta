import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { samsungModule } from './share.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const [, version] = /<widget[^>]* version="([^"]+)"/.exec(readFileSync('app/config.xml', 'utf8'))
const out = 'dist/app'
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

/** La app es la de LG (lg/src); los módulos que están también en src/ reemplazan a los suyos. */
const samsung = {
	name: 'samsung',
	setup(b) {
		b.onResolve({ filter: /^\.\.?\// }, ({ path, importer }) => {
			const own = importer && samsungModule(path, importer)
			return own ? { path: own } : null
		})
	},
}

// Tizen 5.5 (2020) trae Chromium 69. Un solo archivo clásico: los módulos no cargan desde file://
await build({
	entryPoints: ['../lg/src/main.js'],
	outfile: `${out}/bundle.js`,
	bundle: true,
	minify: true,
	format: 'iife',
	target: 'chrome69',
	define: { VERSION: JSON.stringify(version) },
	plugins: [samsung],
	logLevel: 'info',
})

for (const f of ['config.xml', 'index.html', 'icon.png']) cpSync(`app/${f}`, `${out}/${f}`)
cpSync('../lg/app/fonts', `${out}/fonts`, { recursive: true })
writeFileSync(`${out}/style.css`, readFileSync('../lg/app/style.css', 'utf8') + readFileSync('app/samsung.css', 'utf8'))
// El .wgt se reparte suelto: tiene que llevar adentro la licencia y la atribución
cpSync('../LICENSE', `${out}/LICENSE`)
cpSync('NOTICE', `${out}/NOTICE`)
