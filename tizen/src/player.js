import { Player as Shared } from '../../lg/src/player.js'

/** El reproductor es el de LG; acá se agrega que pueda quedar en espera cuando la tele pasa a otra cosa. */
export class Player extends Shared {
	/** Devuelve false si no se puede esperar y hay que cerrarlo. */
	suspend() {
		const { video, stream } = this
		// Con la app oculta no corre nada: una conversión se quedaría sin avisos y el servidor la corta al minuto
		if (!video || !video.suspend || !this.reporting || this.loading || !stream.direct) return false
		if (this.scrub != null) this.cancelScrub()
		// El avance se guarda ya: puede que la app no vuelva
		this.report('/Stopped')
		return video.suspend()
	}

	resume() {
		if (!this.video || !this.video.resume) return
		this.spin(true)
		this.video.resume()
	}
}
