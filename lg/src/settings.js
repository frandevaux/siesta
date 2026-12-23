import { signOut } from './api.js'
import { appear, el, focus, focused } from './dom.js'
import { LATIN } from './languages.js'
import { prefs, session } from './prefs.js'

export const QUALITIES = [['Máxima', 200], ['40 Mbps', 40], ['20 Mbps', 20], ['10 Mbps', 10], ['6 Mbps', 6], ['3 Mbps', 3]]
const LANGUAGES = [['Español latino', LATIN], ['Español', 'es'], ['Inglés', 'en'], ['Portugués', 'pt'], ['Francés', 'fr'], ['Italiano', 'it']]
const seconds = list => list.map(s => [`${s} s`, s])

export class SettingsPage {
	constructor(host) {
		this.host = host
		this.el = el('page settings')
		this.list = el('settings-list', this.el)
		this.el.onscroll = () => host.scrolled(this, this.el.scrollTop)
		this.build()
	}

	build() {
		const at = this.rows ? this.rows.indexOf(focused()) : -1
		this.list.textContent = ''
		this.rows = []
		this.section('Reproducción')
		this.pick('Idioma del audio', 'audioLanguage', [['El del archivo', ''], ...LANGUAGES])
		this.pick('Subtítulos al empezar', 'subtitleLanguage', [['Apagados', ''], ...LANGUAGES])
		this.pick('Tamaño de los subtítulos', 'subtitleSize', [['Chico', .8], ['Normal', 1], ['Grande', 1.25], ['Muy grande', 1.5]])
		this.pick('Intros y resúmenes', 'intros', [['Preguntar', 'ask'], ['Saltar solo', 'auto'], ['No hacer nada', 'off']])
		this.pick('Adelantar', 'forward', seconds([10, 15, 30, 60]))
		this.pick('Retroceder', 'back', seconds([5, 10, 15, 30]))
		this.pick('Calidad máxima', 'maxMbps', QUALITIES)
		this.section('Cuenta')
		this.row('Servidor', session.server.replace(/^https?:\/\//, ''))
		this.row('Cerrar sesión', '', () => this.host.choose('¿Cerrar sesión en esta tele?', [
			{ label: 'Cancelar', selected: true },
			{ label: 'Cerrar sesión', action: async () => { await signOut(); this.host.sessionExpired() } },
		]))
		this.row('Versión', VERSION)
		if (at >= 0) focus(this.rows[at])
	}

	section(name) { el('settings-section', this.list, name) }

	pick(name, key, options) {
		const now = options.find(o => o[1] === prefs[key])
		this.row(name, now ? now[0] : '', () => this.host.choose(name, options.map(([label, v]) => ({
			label, selected: v === prefs[key], action: () => { prefs[key] = v; this.build() },
		}))))
	}

	row(name, value, action) {
		const r = el('setting f', this.list)
		el('name', r, name)
		el('value', r, value)
		r.onpick = action
		this.rows.push(r)
	}

	at(i) {
		if (!this.rows[i]) return false
		focus(this.rows[i])
		// La primera fila deja ver las pestañas
		if (i === 0) this.el.scrollTop = 0
		else this.rows[i].scrollIntoView({ block: 'nearest' })
		return true
	}

	key(k) {
		const i = this.rows.indexOf(focused())
		if (k === 'down') this.at(i + 1)
		if (k === 'up' && !this.at(i - 1)) this.host.focusNav()
	}

	wheel(d) { this.el.scrollTop += d * 160 }
	focusContent() { return this.at(0) }

	enter(animate, focusIt) {
		this.el.style.display = ''
		if (animate) appear(this.el)
		this.host.backdrop.show(null, true)
		this.host.scrolled(this, this.el.scrollTop)
		if (focusIt) this.focusContent()
	}
	leave() { this.el.style.display = 'none' }
	destroy() {}
	refresh() {}
	toTop() { return this.el.scrollTop > 0 && this.at(0) }
}
