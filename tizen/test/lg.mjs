// Corre las pruebas de LG sobre la app de Samsung: misma funcionalidad, con AVPlay simulado. Uso: npm run e2e:lg [prueba…]
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SUITES = ['player', 'ambient', 'languages', 'subtitles', 'seasons', 'english', 'home', 'videos', 'nav']
const here = fileURLToPath(new URL('.', import.meta.url))
const asked = process.argv.slice(2)
const failed = (asked.length ? asked : SUITES).filter(s => {
	console.log(`\n## ${s}`)
	return spawnSync(process.execPath, ['--import', `${here}lg-hooks.mjs`, `${here}../../lg/test/${s}.mjs`], { stdio: 'inherit', cwd: `${here}..` }).status !== 0
})
console.log(failed.length ? `\nFallaron: ${failed.join(', ')}` : '\nTodas bien')
process.exit(failed.length ? 1 : 0)
