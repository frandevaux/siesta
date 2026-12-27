// Los mismos reemplazos que hace tools/build.mjs, para que las pruebas carguen lg/src con lo de Samsung
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { samsungModule } from '../tools/share.mjs'

registerHooks({
	resolve(path, context, next) {
		const from = context.parentURL
		const own = from && from.startsWith('file:') && /^\.\.?\//.test(path) && samsungModule(path, fileURLToPath(from))
		return own ? { url: pathToFileURL(own).href, shortCircuit: true } : next(path, context)
	},
})
