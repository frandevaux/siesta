import { TRANSCODE } from '../../lg/src/api.js'
import { Player as Shared } from '../../lg/src/player.js'
import { t } from '../../lg/src/texts.js'
import { note, played } from './diagnostics.js'

/** Quieto sin que la tele avise nada: cuándo mostrar que está cargando y cuándo pedirlo otra vez. */
const NOTICE = 8000, STUCK = 30000
/** Una conversión puede tardar en arrancar. El archivo original tiene su propio límite, más corto. */
const NEVER_STARTED = 60000
/** Veces seguidas que se pide otra vez un video trabado. */
const RETRIES = 2
/** Avances seguidos (uno cada 250 ms) para dar por superada una traba. */
const STEADY = 40
/** Trabado a esta distancia del final, se da por terminado. */
const TAIL = 3000

/** El reproductor es el de LG; acá se agrega la espera en segundo plano y no quedarse cargando para siempre. */
export class Player extends Shared {
	open(url, startMs) {
		this.openedAt = performance.now()
		super.open(url, startMs)
	}

	report(event) {
		if (event === '' && this.openedAt && this.video) {
			const { method, reasons } = this.stream
			played({ method, reasons, media: this.video.describe(), ms: Math.round(performance.now() - this.openedAt) })
			this.openedAt = 0
		}
		super.report(event)
	}

	failed(error) {
		note(`${error && error.message} (${this.stream.method})`)
		super.failed(error)
	}

	fail(why) {
		note(why || t('play_failed'))
		super.fail(why)
	}

	tick() {
		super.tick()
		if (!this.dead) this.watch()
	}

	/** Mira que el video avance. En pausa, cargando, oculto o con un error ya avisado no hay nada que esperar. */
	watch() {
		const { video, position: at } = this
		const now = performance.now()
		const id = this.item && this.item.id
		if (id && id !== this.watched) { this.watched = id; this.stalls = 0 }
		const idle = !video || this.loading || this.paused || video.error || video.ended || document.hidden
		if (idle || video !== this.seen || at !== this.stillAt) {
			const advanced = !idle && video === this.seen && Math.abs(at - this.stillAt) < 2000
			this.steady = advanced ? this.steady + 1 : 0
			if (this.steady >= STEADY) this.stalls = 0
			if (this.frozen && advanced) this.spin(false)
			this.frozen = false
			this.seen = video
			this.stillAt = at
			this.since = now
			return
		}
		const still = now - this.since
		if (still > NOTICE && !this.frozen) { this.frozen = true; this.spin(true) }
		if (still > (this.reporting ? STUCK : NEVER_STARTED)) { this.since = now; this.stuck() }
	}

	stuck() {
		const { method } = this.stream
		if (!this.reporting) {
			note(`${t('never_started')} (${method})`)
			return this.mode < TRANSCODE ? this.restart(this.mode + 1) : this.fail(t('never_started'))
		}
		// Hay archivos que duran un poco menos de lo que dicen
		if (this.duration && this.position >= this.duration - TAIL) return this.video.finish()
		note(`${t('stalled')} (${method})`)
		if (++this.stalls > RETRIES) this.fail(t('stalled'))
		else this.restart()
	}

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
		this.since = performance.now() // el tiempo oculta no cuenta como traba
		this.spin(true)
		this.video.resume()
	}
}
