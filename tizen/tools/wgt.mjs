// Arma el paquete. Un .wgt es un .zip con config.xml en la raíz; la firma la agrega después cada uno con su certificado
import { zipSync } from 'fflate'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const files = {}
for (const f of readdirSync('dist/app', { recursive: true, withFileTypes: true })) {
	if (!f.isFile() || f.name.startsWith('.')) continue
	const path = `${f.parentPath}/${f.name}`.replace(/\\/g, '/')
	files[path.slice('dist/app/'.length)] = readFileSync(path)
}
const zip = zipSync(files, { level: 9 })
writeFileSync('dist/siesta-samsung.wgt', zip)
console.log(`dist/siesta-samsung.wgt  ${Math.round(zip.length / 1024)} KB, ${Object.keys(files).length} archivos, sin firmar`)
