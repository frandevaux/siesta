import * as api from './api.js'
import { el, focus, focused, hasFocus, pill, step } from './dom.js'
import { session } from './prefs.js'

const SERVER = 'server', CODE = 'code', PASSWORD = 'password'

/** Dirección del servidor (a mano) y después Quick Connect o usuario y contraseña. */
export class Login {
	constructor(host) {
		this.host = host
		this.turn = 0
		this.noQuickConnect = false
		this.el = el('login')
		this.title = el('login-title', this.el)
		this.help = el('login-help', this.el)
		this.address = this.input('url', '192.168.1.10:8096', () => this.connect())
		this.name = this.input('text', 'Usuario', () => this.password.focus())
		this.password = this.input('password', 'Contraseña', () => this.enter())
		this.password.parentNode.classList.add('second')
		this.code = el('login-code', this.el)
		this.buttons = el('login-buttons', this.el)
		if (session.server) this.quickConnect()
		else this.askServer()
	}

	input(type, hint, submit) {
		const field = el('field f', this.el)
		const input = field.appendChild(document.createElement('input'))
		input.type = type
		input.placeholder = hint
		input.autocomplete = 'off'
		input.spellcheck = false
		input.setAttribute('autocapitalize', 'off')
		input.onfocus = () => focus(field)
		input.onsubmit = () => { input.blur(); submit() }
		field.onpick = () => { input.blur(); input.focus() }
		return input
	}

	show(mode, title, help, buttons) {
		this.mode = mode
		this.title.textContent = title
		this.help.textContent = help
		this.fields = mode === SERVER ? [this.address] : mode === PASSWORD ? [this.name, this.password] : []
		for (const i of [this.address, this.name, this.password]) { i.blur(); i.parentNode.style.display = this.fields.includes(i) ? '' : 'none' }
		this.password.value = ''
		this.code.style.display = mode === CODE ? '' : 'none'
		this.buttons.textContent = ''
		for (const [text, action] of buttons) this.buttons.appendChild(pill(text, action))
		focus(this.fields.length ? this.fields[0].parentNode : this.buttons.children[0])
		return ++this.turn
	}

	askServer(error) {
		this.show(SERVER, 'Tu servidor Jellyfin', error || 'Escribí la dirección como aparece en el navegador.', [['Conectar', () => this.connect()]])
		if (!error) this.address.value = session.server.replace(/^http:\/\//, '')
	}

	async connect() {
		const typed = this.address.value.trim().replace(/\/+$/, '')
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

	accept(r) {
		session.login(r.AccessToken, r.User.Id)
		this.host.loggedIn()
	}

	askPassword(notice) {
		// Sin Quick Connect, volver al código no lleva a ningún lado: se ofrece cambiar de servidor
		this.show(PASSWORD, 'Iniciar sesión', notice || 'Con tu usuario y contraseña de Jellyfin.', [
			['Entrar', () => this.enter()],
			this.noQuickConnect ? ['Cambiar servidor', () => this.askServer()] : ['Usar Quick Connect', () => this.quickConnect()],
		])
	}

	async enter() {
		const name = this.name.value.trim()
		if (!name) return focus(this.name.parentNode)
		if (this.entering) return
		this.entering = true
		const turn = ++this.turn
		this.help.textContent = 'Entrando…'
		try {
			const r = await api.passwordLogin(name, this.password.value)
			if (turn === this.turn) this.accept(r)
		} catch (e) {
			if (turn !== this.turn) return
			this.help.textContent = e.code === 401 ? 'Usuario o contraseña incorrectos.' : `No se pudo entrar: ${e.message}`
			this.password.value = ''
			focus(this.password.parentNode)
		} finally { this.entering = false }
	}

	async quickConnect() {
		const help = 'En otro dispositivo con la sesión iniciada, abrí Usuario → Quick Connect e ingresá este código.'
		this.noQuickConnect = false
		const turn = this.show(CODE, 'Quick Connect', help, [['Usar contraseña', () => this.askPassword()], ['Cambiar servidor', () => this.askServer()]])
		const wait = ms => new Promise(r => setTimeout(r, ms))
		this.code.textContent = '······'
		while (turn === this.turn) {
			let started = false
			try {
				const { Code, Secret } = await api.quickConnectStart()
				if (turn !== this.turn) return
				started = true
				this.code.textContent = Code
				this.help.textContent = help
				// El servidor vence los códigos a los 10 minutos: se pide otro un poco antes
				for (let n = 0; n < 280; n++) {
					await wait(2000)
					if (turn !== this.turn) return
					if (!(await api.quickConnectReady(Secret))) continue
					if (turn !== this.turn) return
					const r = await api.quickConnectLogin(Secret)
					if (turn === this.turn) this.accept(r)
					return
				}
			} catch (e) {
				if (turn !== this.turn) return
				if (!started && e.code === 401) {
					this.noQuickConnect = true
					return this.askPassword('Este servidor no tiene Quick Connect activado. Entrá con tu usuario y contraseña.')
				}
				this.help.textContent = `Quick Connect no respondió (${e.message}). Reintentando…`
				await wait(3000)
			}
		}
	}

	/** Atrás vuelve de la contraseña al código; false si no hay a dónde volver. */
	back() {
		if (this.mode !== PASSWORD) return false
		if (this.noQuickConnect) this.askServer()
		else this.quickConnect()
		return true
	}

	key(k) {
		const fields = this.fields.map(i => i.parentNode)
		if (!focused()) return focus(fields[0] || this.buttons.children[0])
		if (hasFocus(this.buttons)) {
			if (k === 'up') focus(fields[fields.length - 1])
			else if (k !== 'down') step(this.buttons, k === 'left' ? -1 : 1)
			return
		}
		const at = fields.indexOf(focused())
		if (k === 'down') focus(fields[at + 1] || this.buttons.children[0])
		if (k === 'up') focus(fields[at - 1])
	}

	remove() { this.turn++; this.password.value = ''; this.el.remove() }
}
