import { signOut } from './api.js'
import { appear, el, focus, focused } from './dom.js'
import { LATIN } from './languages.js'
import { prefs, session } from './prefs.js'
import { t } from './texts.js'

export const qualities = () => [[t('quality_max'), 200], ['40 Mbps', 40], ['20 Mbps', 20], ['10 Mbps', 10], ['6 Mbps', 6], ['3 Mbps', 3]]
const seconds = list => list.map(s => [t('seconds', s), s])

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
		this.section(t('section_playback'))
		this.pick(t('start_subtitles'), 'subtitleLanguage', [[t('subtitles_off'), ''], [t('english'), 'en'], [t('latin_spanish'), LATIN], [t('spanish'), 'es'], [t('portuguese'), 'pt'],
			[t('french'), 'fr'], [t('italian'), 'it'], [t('german'), 'de'], [t('japanese'), 'ja'], [t('korean'), 'ko']])
		this.pick(t('subtitle_size'), 'subtitleSize', [[t('size_small'), .8], [t('size_normal'), 1], [t('size_large'), 1.25], [t('size_huge'), 1.5]])
		this.pick(t('intros'), 'intros', [[t('intros_ask'), 'ask'], [t('intros_auto'), 'auto'], [t('intros_off'), 'off']])
		this.pick(t('skip_forward'), 'forward', seconds([10, 15, 30, 60]))
		this.pick(t('skip_back'), 'back', seconds([5, 10, 15, 30]))
		this.pick(t('max_quality'), 'maxMbps', qualities())
		this.section(t('account'))
		this.row(t('server'), session.server.replace(/^https?:\/\//, ''))
		this.row(t('refresh'), '', () => this.host.refreshAll())
		this.row(t('sign_out'), '', () => this.host.choose(t('sign_out_ask'), [
			{ label: t('cancel'), selected: true },
			{ label: t('sign_out'), action: async () => { await signOut(); this.host.sessionExpired() } },
		]))
		this.row(t('version'), VERSION)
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
