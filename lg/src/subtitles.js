const escape = s => s.replace(/&(?!(amp|lt|gt|nbsp|lrm|rlm);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Deja solo cursiva, negrita y subrayado; cualquier otra etiqueta se descarta. */
function clean(text) {
	return text.split(/(<\/?[ibu]>)/i).map((part, i) => (i % 2 ? part.toLowerCase() : escape(part.replace(/<[^>]*>/g, '')))).join('').replace(/\n/g, '<br>')
}

function time(s) {
	const p = s.trim().replace(',', '.').split(':').map(Number)
	return p.reduce((t, n) => t * 60 + n, 0) * 1000
}

export function parseVtt(text) {
	const cues = []
	for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
		const lines = block.split('\n')
		const at = lines.findIndex(l => l.includes('-->'))
		if (at < 0) continue
		const [from, rest] = lines[at].split('-->')
		const [to, ...settings] = rest.trim().split(/\s+/)
		const line = settings.find(s => s.startsWith('line:'))
		const body = lines.slice(at + 1).join('\n').trim()
		if (body) cues.push({ start: time(from), end: time(to), html: clean(body), top: !!line && parseFloat(line.slice(5)) >= 0 && parseFloat(line.slice(5)) < 40 })
	}
	return cues.sort((a, b) => a.start - b.start)
}

/** Texto de un ASS sin sus efectos: libass no corre fluido en las teles y recodificar sería peor. */
export function parseAss(text) {
	const cues = []
	let fields = null
	let events = false
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim()
		if (line[0] === '[') { events = /^\[events\]/i.test(line); continue }
		if (!events) continue
		if (/^format:/i.test(line)) { fields = line.slice(7).split(',').map(f => f.trim().toLowerCase()); continue }
		if (!fields || !/^dialogue:/i.test(line)) continue
		const parts = line.slice(9).split(',')
		const value = name => parts[fields.indexOf(name)] || ''
		const body = parts.slice(fields.length - 1).join(',')
		if (/\\p[1-9]/.test(body)) continue // dibujos vectoriales
		const align = Number((/\\an(\d)/.exec(body) || [])[1])
		const plain = body
			.replace(/\{[^}]*\}/g, t => (/\\i1/.test(t) ? '<i>' : /\\i0/.test(t) ? '</i>' : ''))
			.replace(/\\N/g, '\n').replace(/\\n|\\h/g, ' ').trim()
		if (plain) cues.push({ start: time(value('start')), end: time(value('end')), html: clean(plain), top: align >= 7 })
	}
	return cues.sort((a, b) => a.start - b.start)
}
