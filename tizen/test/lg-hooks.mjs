// Las pruebas de LG abren la app con su browser.mjs: acá se cambia por el de Samsung
import { registerHooks } from 'node:module'
import { different } from './browser.mjs'

/** Opciones que AVPlay no tiene: en la prueba en inglés se saltean, en vez de cortarla. */
const MISSING = ["['Speed', '0.5×', '1.25×', 'Normal'], ", ", 'Fill and crop'", "if (name === 'Speed') "]

registerHooks({
	load(url, context, next) {
		const r = next(url, context)
		if (!url.endsWith('/lg/test/english.mjs')) return r
		let source = String(r.source)
		for (const text of MISSING) {
			if (!source.includes(text)) throw new Error(`english.mjs cambió: falta ${text}`)
			source = source.replace(text, '')
		}
		return { ...r, source }
	},
	resolve: (path, context, next) => (path === './browser.mjs' && /\/lg\/test\//.test(context.parentURL)
		? { url: new URL('browser.mjs', import.meta.url).href, shortCircuit: true } : next(path, context)),
})

Object.assign(different, {
	'abren el mismo menú': 'sin Velocidad: AVPlay no la tiene',
	'baja el volumen y sobrevive al cambio de episodio': 'AVPlay no tiene volumen propio',
})
