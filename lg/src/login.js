import * as api from './api.js'
import { el, focus, focused, hasFocus, pill, step } from './dom.js'
import { session } from './prefs.js'
import { candidates, PORT, prefix, search } from './servers.js'
import { t } from './texts.js'
import { tv } from './tv.js'

const SERVER = 'server', CODE = 'code', PASSWORD = 'password'

/** Dirección del servidor (encontrada en la red o a mano) y después Quick Connect o usuario y contraseña. */
export class Login {
	constructor(host) {
		this.host = host
		this.turn = 0
		this.noQuickConnect = false
		this.el = el('login')
		this.title = el('login-title', this.el)
		this.help = el('login-help', this.el)
		this.address = this.input('url', '192.168.1.10:8096', () => this.connect())
		// Lo que se va a probar, a la vista mientras se escribe
		this.address.oninput = () => {
			const [first] = candidates(this.address.value, prefix())
			this.help.textContent = first ? t('server_trying', first.replace(/^http:\/\//, '')) : this.serverHelp()
		}
		/** Los ya usados y los que se encuentran en la red. */
		this.servers = el('login-servers', this.el)
		this.listed = []
		this.name = this.input('text', t('username'), () => this.password.focus())
		this.password = this.input('password', t('password'), () => this.enter())
		this.password.parentNode.classList.add('second')
		this.code = el('login-code', this.el)
		this.buttons = el('login-buttons', this.el)
		session.known.forEach(s => this.list(s))
		// La IP de la tele puede llegar después de abrir esta pantalla
		tv.onNetwork = () => { if (!this.dead && this.mode === SERVER) this.search() }
		if (session.server) this.quickConnect()
		else this.askServer()
	}

	list(s) {
		if (this.listed.length >= 3 || this.listed.some(x => x.url === s.url)) return
		this.listed.push(s)
		const address = s.url.replace(/^http:\/\//, '')
		this.servers.appendChild(pill([s.name, address].filter(Boolean).join('  ·  '), () => this.connect([s.url], address)))
		this.suggest()
	}

	/** Con un servidor a la vista alcanza con OK, salvo que ya se haya tocado algo. */
	suggest() {
		if (this.mode === SERVER && this.listed.length && !this.address.value && focused() === this.address.parentNode && this.host.touched <= this.askedAt) focus(this.servers.children[0])
	}

	serverHelp() { return t(this.listed.length ? 'server_choose' : this.searching ? 'server_searching' : 'server_help') }

	async search() {
		if (this.searching || !prefix()) return
		this.address.placeholder = `${prefix()}10:${PORT}`
		const before = [t('server_help'), t('server_searching')]
		// Con la dirección a medio escribir o un aviso a la vista, el texto de ayuda no se toca
		const update = () => { if (this.mode === SERVER && before.includes(this.help.textContent)) this.help.textContent = this.serverHelp() }
		this.searching = true
		update()
		await search(s => { this.list(s); update() }, () => !this.dead)
		this.searching = false
		update()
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
		this.servers.style.display = mode === SERVER ? '' : 'none'
		this.code.style.display = mode === CODE ? '' : 'none'
		this.buttons.textContent = ''
		for (const [text, action] of buttons) this.buttons.appendChild(pill(text, action))
		focus(this.fields.length ? this.fields[0].parentNode : this.buttons.children[0])
		return ++this.turn
	}

	askServer(error) {
		this.show(SERVER, t('your_server'), error || this.serverHelp(), [[t('connect'), () => this.connect()]])
		if (error) return
		this.address.value = session.server.replace(/^http:\/\//, '')
		this.askedAt = performance.now()
		this.suggest()
		this.search()
	}

	async connect(urls = candidates(this.address.value, prefix()), typed = this.address.value.trim().replace(/\/+$/, '')) {
		if (!urls.length) return
		const turn = ++this.turn
		this.help.textContent = t('connecting')
		for (const url of urls) {
			let info = null
			try { info = await api.publicInfo(url) } catch (e) { /* se prueba la que sigue */ }
			if (turn !== this.turn) return
			if (!info || !info.Id) continue
			const used = { url, name: info.ServerName || '' }
			session.server = url
			session.remember(used)
			this.list(used)
			return this.quickConnect()
		}
		this.askServer(t('no_server', typed))
	}

	accept(r) {
		session.login(r.AccessToken, r.User.Id)
		this.host.loggedIn()
	}

	askPassword(notice) {
		// Sin Quick Connect, volver al código no lleva a ningún lado: se ofrece cambiar de servidor
		this.show(PASSWORD, t('sign_in'), notice || t('sign_in_help'), [
			[t('enter'), () => this.enter()],
			this.noQuickConnect ? [t('change_server'), () => this.askServer()] : [t('use_quick_connect'), () => this.quickConnect()],
		])
	}

	async enter() {
		const name = this.name.value.trim()
		if (!name) return focus(this.name.parentNode)
		if (this.entering) return
		this.entering = true
		const turn = ++this.turn
		this.help.textContent = t('entering')
		try {
			const r = await api.passwordLogin(name, this.password.value)
			if (turn === this.turn) this.accept(r)
		} catch (e) {
			if (turn !== this.turn) return
			this.help.textContent = e.code === 401 ? t('wrong_password') : t('sign_in_failed', e.message)
			this.password.value = ''
			focus(this.password.parentNode)
		} finally { this.entering = false }
	}

	async quickConnect() {
		const help = t('quick_connect_help')
		this.noQuickConnect = false
		const turn = this.show(CODE, 'Quick Connect', help, [[t('use_password'), () => this.askPassword()], [t('change_server'), () => this.askServer()]])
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
					return this.askPassword(t('quick_connect_off'))
				}
				this.help.textContent = t('quick_connect_retry', e.message)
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
		const fields = [...this.fields.map(i => i.parentNode), ...(this.mode === SERVER ? this.servers.children : [])]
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

	remove() { this.dead = true; this.turn++; this.password.value = ''; this.el.remove() }
}
