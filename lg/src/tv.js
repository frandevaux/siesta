import { session } from './prefs.js'

/** Lo propio de webOS. En un navegador común todo esto queda en los valores por defecto. */
const chrome = Number((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1]) || 0
const onTv = /Web0S/i.test(navigator.userAgent)

export const tv = {
	onTv,
	// LG publica qué Chromium trae cada versión; es más confiable que preguntarle al sistema
	version: !onTv ? 0 : chrome >= 132 ? 26 : chrome >= 120 ? 25 : chrome >= 108 ? 24 : chrome >= 94 ? 23 : chrome >= 87 ? 22 : chrome >= 79 ? 6 : 5,
	dolbyVision: false,
	ip: '',
}

/** Teclas del control. Los códigos por encima de 400 son los de LG. */
export const KEYS = {
	37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 461: 'back', 27: 'back',
	415: 'play', 19: 'pause', 10252: 'playpause', 179: 'playpause', 32: 'playpause', 413: 'stop', 412: 'rewind', 417: 'forward', 176: 'next', 177: 'previous',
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
	const network = new window.PalmServiceBridge()
	network.onservicecallback = text => {
		try {
			const c = JSON.parse(text)
			const on = [c.wired, c.wifi].find(n => n && n.state === 'connected' && n.ipAddress)
			if (on) { tv.ip = on.ipAddress; if (tv.onNetwork) tv.onNetwork() }
		} catch (e) { console.warn('Sin datos de la red', e) }
	}
	network.call('luna://com.palm.connectionmanager/getStatus', '{}')
	tv.bridges = [bridge, network] // si se liberan, las respuestas no llegan
}

/** Salir: webOS muestra su propia confirmación. */
export function leaveApp() {
	const system = window.webOSSystem || window.PalmSystem
	if (system && system.platformBack) system.platformBack()
	else window.close()
}
