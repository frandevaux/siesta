import { SettingsPage as Shared } from '../../lg/src/settings.js'
import { focus } from '../../lg/src/dom.js'
import { session } from '../../lg/src/prefs.js'
import { decimal, language, t } from '../../lg/src/texts.js'
import { forget, lastPlayed, missing, problems } from './diagnostics.js'
import { tv } from './tv.js'

export { qualities } from '../../lg/src/settings.js'

const METHODS = { DirectPlay: 'play_original', DirectStream: 'play_repackaged', Transcode: 'play_converted' }
const when = ms => new Date(ms).toLocaleString(language, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Todo en una pantalla, para sacarle una foto. */
class DiagnosticsPage extends Shared {
	constructor(host) {
		super(host)
		this.el.classList.add('diagnostics')
	}

	build() {
		this.list.textContent = ''
		this.rows = []
		this.section(t('diagnostics'))
		this.row(t('tv_model'), session.deviceName)
		const [, engine] = /Chrome\/(\d+)/.exec(navigator.userAgent) || []
		this.row(t('version'), [`Siesta ${VERSION}`, `Tizen ${tv.version || '?'}`, engine && `Chromium ${engine}`].filter(Boolean).join('  ·  '))
		this.row(t('tv_panel'), tv.uhd8k ? '8K' : tv.uhd ? '4K' : 'Full HD')
		if (missing.size) this.row(t('tv_missing'), [...missing].join(', '))
		const last = lastPlayed()
		if (last) {
			this.row(t('last_played'), [METHODS[last.method] && t(METHODS[last.method]), last.media, t('started_in', decimal((last.ms / 1000).toFixed(1)))].filter(Boolean).join('  ·  '))
			if (last.reasons && last.method !== 'DirectPlay') this.row(t('converted_why'), last.reasons)
		}
		this.section(t('last_problems'))
		const list = problems()
		if (!list.length) this.row(t('no_problems'), '')
		for (const p of list) this.row(when(p.at), p.times > 1 ? `${p.text}  ×${p.times}` : p.text)
		this.row(t('clear'), '', () => { forget(); this.build(); this.focusContent() })
		this.section(t('diagnostics_private'))
	}
}

export class SettingsPage extends Shared {
	build() {
		super.build()
		this.row(t('diagnostics'), '', () => { this.left = true; this.host.push(new DiagnosticsPage(this.host)) })
	}

	focusContent() {
		if (!this.left) return super.focusContent()
		// De vuelta del diagnóstico, en la misma fila
		this.left = false
		const row = this.rows[this.rows.length - 1]
		row.scrollIntoView({ block: 'nearest' })
		return focus(row)
	}
}
