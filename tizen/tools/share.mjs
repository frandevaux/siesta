import { existsSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LG = fileURLToPath(new URL('../../lg/src', import.meta.url))
const SAMSUNG = fileURLToPath(new URL('../src', import.meta.url))

/** Módulo de src/ que reemplaza al que pide un archivo de lg/src, o null si vale el de LG. */
export function samsungModule(path, importer) {
	if (relative(LG, importer).startsWith('..')) return null
	const name = relative(LG, resolve(dirname(importer), path))
	const own = resolve(SAMSUNG, name)
	return !name.startsWith('..') && existsSync(own) ? own : null
}
