import { session } from './prefs.js'

/** Lo propio de webOS. En un navegador común todo esto queda en los valores por defecto. */
const chrome = Number((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1]) || 0
const onTv = /Web0S/i.test(navigator.userAgent)

export const tv = {
	onTv,
	// LG publica qué Chromium trae cada versión; es más confiable que preguntarle al sistema
	version: !onTv ? 0 : chrome >= 132 ? 26 : chrome >= 120 ? 25 : chrome >= 108 ? 24 : chrome >= 94 ? 23 : chrome >= 87 ? 22 : chrome >= 79 ? 6 : 5,
	dolbyVision: false,
}

export function detect() {
	if (!window.PalmServiceBridge) return
	const bridge = new window.PalmServiceBridge()
	bridge.onservicecallback = text => {
		try {
			const c = JSON.parse(text).configs || {}
			tv.dolbyVision = c['tv.config.supportDolbyHDRContents'] === true
			const model = c['tv.model.modelname']
			if (model) session.deviceName = `LG ${model}`.replace(/[^\x20-\x7e]|"/g, '')
		} catch (e) { console.warn('Sin datos del modelo', e) }
	}
	bridge.call('luna://com.webos.service.config/getConfigs', JSON.stringify({ configNames: ['tv.model.modelname', 'tv.config.supportDolbyHDRContents'] }))
	tv.bridge = bridge // si se libera, la respuesta no llega
}

/** Salir: webOS muestra su propia confirmación. */
export function leaveApp() {
	const system = window.webOSSystem || window.PalmSystem
	if (system && system.platformBack) system.platformBack()
	else window.close()
}
