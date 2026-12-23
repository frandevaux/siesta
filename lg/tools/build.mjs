import { build } from 'esbuild'
import { copyFileSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('app/appinfo.json', 'utf8'))

// webOS TV 6 (2021) trae Chromium 79. Un solo archivo clásico: los módulos no cargan desde file://
await build({
	entryPoints: ['src/main.js'],
	outfile: 'app/bundle.js',
	bundle: true,
	minify: true,
	format: 'iife',
	target: 'chrome79',
	define: { VERSION: JSON.stringify(version) },
	logLevel: 'info',
})

// El .ipk se reparte suelto: tiene que llevar adentro la licencia y la atribución
copyFileSync('../LICENSE', 'app/LICENSE')
copyFileSync('NOTICE', 'app/NOTICE')
