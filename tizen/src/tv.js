import { session } from '../../lg/src/prefs.js'
import { t } from '../../lg/src/texts.js'
import { missing, watchErrors } from './diagnostics.js'

/** Lo propio de Samsung. En un navegador común todo esto queda en los valores por defecto. */
const version = Number((/Tizen (\d+\.\d+)/.exec(navigator.userAgent) || [])[1]) || 0

export const tv = {
	onTv: version > 0,
	version,
	/** Resolución del panel. Si la tele no contesta se supone 4K: si no puede, se le pide la conversión al servidor. */
	uhd: true,
	uhd8k: false,
	ip: '',
}

/** Teclas del control. Las flechas, OK y Volver llegan siempre; las demás hay que registrarlas. */
export const KEYS = {
	37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 10009: 'back', 27: 'back',
	415: 'play', 19: 'pause', 10252: 'playpause', 179: 'playpause', 32: 'playpause', 413: 'stop', 412: 'rewind', 417: 'forward',
	// Teclado en pantalla: Listo y Cancelar
	65376: 'ok', 65385: 'back',
}
const MEDIA = {
	MediaPlayPause: 'playpause', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop', MediaRewind: 'rewind', MediaFastForward: 'forward',
	// En el control común son Retroceder y Adelantar mantenidos: ahí se espera seguir de largo, no cambiar de episodio
	MediaTrackPrevious: 'rewind', MediaTrackNext: 'forward',
}
const DONE = 65376, CANCEL = 65385, BACK = 10009

/** Cada dato se pide por separado: que un modelo no tenga uno no puede dejar sin los otros. */
function ask(what, f) {
	try { return f() } catch (e) { missing.add(what); console.warn(`Sin ${what}`, e && e.name) }
}

export function detect() {
	const { tizen, webapis } = window
	watchErrors()
	session.deviceName = 'Samsung TV'
	if (tizen) {
		tv.version = parseFloat(ask('versión de Tizen', () => tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'))) || tv.version
		for (const name of Object.keys(MEDIA)) ask(`tecla ${name}`, () => {
			tizen.tvinputdevice.registerKey(name)
			// Samsung avisa que los códigos pueden cambiar según el modelo
			const key = tizen.tvinputdevice.getKey(name)
			if (key && key.code) KEYS[key.code] = MEDIA[name]
		})
	}
	if (webapis) {
		const info = webapis.productinfo
		const model = ask('modelo', () => info.getRealModel() || info.getModel())
		if (model) session.deviceName = `Samsung ${model}`.replace(/[^\x20-\x7e]|"/g, '')
		tv.uhd = ask('resolución', () => info.isUdPanelSupported()) !== false
		tv.uhd8k = ask('resolución 8K', () => info.is8KPanelSupported()) === true
		const locate = () => {
			const ip = ask('IP', () => webapis.network.getIp()) || ''
			if (ip === tv.ip) return
			tv.ip = ip
			if (ip && tv.onNetwork) tv.onNetwork()
		}
		locate()
		ask('avisos de red', () => webapis.network.addNetworkStateChangeListener(locate))
	}
	guardKeyboard()
}

/**
 * Listo y Cancelar solo valen con un campo activo: main.js los toma como OK y Volver. Si con Cancelar llega además
 * la tecla Volver, no cuenta: ya cerró el teclado y no tiene que salir de la pantalla.
 */
function guardKeyboard() {
	let cancelled = -Infinity
	addEventListener('keydown', e => {
		const writing = document.activeElement && document.activeElement.tagName === 'INPUT'
		const stray = (e.keyCode === DONE || e.keyCode === CANCEL) && !writing
		const twice = e.keyCode === BACK && !writing && performance.now() - cancelled < 400
		if (e.keyCode === CANCEL) cancelled = performance.now()
		if (stray || twice) { e.preventDefault(); e.stopImmediatePropagation() }
	}, true)
}

/** Samsung pide que la app pregunte antes de salir. Mantener apretado Volver sale igual, y de eso se ocupa la tele. */
export function leaveApp(host) {
	host.choose(t('exit_ask'), [
		{ label: t('cancel'), selected: true },
		{ label: t('exit'), action: () => (window.tizen ? window.tizen.application.getCurrentApplication().exit() : window.close()) },
	])
}
