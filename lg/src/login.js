import * as api from './api.js'
import { el, focus, focused, pill } from './dom.js'
import { session } from './prefs.js'

/** Dirección del servidor (a mano) y Quick Connect. */
export class Login {
	constructor(host) {
		this.host = host
		this.turn = 0
		this.el = el('login')
		this.title = el('login-title', this.el)
		this.help = el('login-help', this.el)
		this.field = el('field f', this.el)
		this.input = this.field.appendChild(document.createElement('input'))
		this.input.placeholder = '192.168.1.10:8096'
		this.input.type = 'url'
		this.input.onfocus = () => focus(this.field)
		this.input.onsubmit = () => { this.input.blur(); this.connect() }
		this.field.onpick = () => { this.input.blur(); this.input.focus() }
		this.code = el('login-code', this.el)
		this.button = this.el.appendChild(pill('', () => (this.asking ? this.connect() : this.askServer())))
		if (session.server) this.quickConnect()
		else this.askServer()
	}

	mode(asking, title, help, button) {
		this.asking = asking
		this.field.style.display = asking ? '' : 'none'
		this.code.style.display = asking ? 'none' : ''
		this.title.textContent = title
		this.help.textContent = help
		this.button.textContent = button
		return ++this.turn
	}

	askServer(error) {
		this.mode(true, 'Tu servidor Jellyfin', error || 'Escribí la dirección como aparece en el navegador.', 'Conectar')
		if (!error) this.input.value = session.server.replace(/^http:\/\//, '')
		focus(this.field)
	}

	async connect() {
		const typed = this.input.value.trim().replace(/\/+$/, '')
		if (!typed) return
		const server = /^https?:\/\//i.test(typed) ? typed : `http://${typed}`
		const turn = ++this.turn
		this.help.textContent = 'Conectando…'
		try {
			const info = await api.publicInfo(server)
			if (turn !== this.turn) return
			if (!info.Id) throw new Error('no es Jellyfin')
			session.server = server
			this.quickConnect()
		} catch (e) { if (turn === this.turn) this.askServer(`No encontré un servidor Jellyfin en ${typed}.`) }
	}

	async quickConnect() {
		const help = 'En otro dispositivo con la sesión iniciada, abrí Usuario → Quick Connect e ingresá este código.'
		const turn = this.mode(false, 'Quick Connect', help, 'Cambiar servidor')
		const wait = ms => new Promise(r => setTimeout(r, ms))
		this.code.textContent = '······'
		focus(this.button)
		while (turn === this.turn) {
			try {
				const { Code, Secret } = await api.quickConnectStart()
				if (turn !== this.turn) return
				this.code.textContent = Code
				this.help.textContent = help
				// El servidor vence los códigos a los 10 minutos: se pide otro un poco antes
				for (let n = 0; n < 280; n++) {
					await wait(2000)
					if (turn !== this.turn) return
					if (!(await api.quickConnectReady(Secret))) continue
					if (turn !== this.turn) return
					await api.quickConnectLogin(Secret)
					return this.host.loggedIn()
				}
			} catch (e) {
				if (turn !== this.turn) return
				this.help.textContent = `Quick Connect no respondió (${e.message}). Reintentando…`
				await wait(3000)
			}
		}
	}

	key(k) {
		if (!this.asking) return
		if (k === 'down') focus(this.button)
		if (k === 'up') focus(this.field)
		if (!focused()) focus(this.field)
	}

	remove() { this.turn++; this.el.remove() }
}
