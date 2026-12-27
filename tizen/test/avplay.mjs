// Orden de llamadas y estados de AVPlay, con una tele simulada. Uso: npm run e2e:avplay (necesita ffmpeg)
import { start } from './browser.mjs'
import { serve } from './server.mjs'

const server = await serve()
const { log } = server
const { page, until, check, expected, remote, shot, fail, end } = await start('avplay', { server: server.url, token: 't', user: 'u' }, 'es-AR', { tracks: ['eng', 'spa', 'por'] })
expected.push('Error de reproducción')
const play = (id, positionMs = 0) => page.evaluate(([id, positionMs]) => { fake.calls.length = 0; host.play({ id, type: 'Movie', positionMs }) }, [id, positionMs])
const running = s => until(s => host.player && host.player.reporting && fake.state === 'PLAYING' && host.player.position > s * 1000, s)
const calls = () => page.evaluate(() => fake.calls.map(c => c.join(' ')))
const names = async () => (await calls()).map(c => c.split(' ')[0])
const close = () => page.evaluate(() => host.closePlayer())
const saver = () => page.evaluate(() => fake.saver)
/** Oculta o muestra la app, como al cambiar de entrada o apagar la tele. */
const hide = on => page.evaluate(on => {
	Object.defineProperty(document, 'hidden', { configurable: true, get: () => on })
	document.dispatchEvent(new Event('visibilitychange'))
}, on)

try {
	await until(() => window.host && host.home)
	await play('a'); await running(.3)
	const from = ['open', 'setListener', 'setDisplayRect', 'setDisplayMethod', 'setSilentSubtitle', 'prepareAsync', 'play']
	check('abre en el orden que pide Samsung', (await names()).join() === from.join(), (await names()).join())
	check('dibuja en toda la pantalla y con la proporción del video', (await calls()).includes('setDisplayRect 0 0 1920 1080') && (await calls()).includes('setDisplayMethod PLAYER_DISPLAY_MODE_LETTER_BOX'))
	check('la página queda transparente delante del video', await page.evaluate(() => getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(document.documentElement).backgroundColor === 'rgba(0, 0, 0, 0)' && !!document.querySelector('.player object[type="application/avplayer"]')))
	check('mientras reproduce no hay protector de pantalla', await saver() === 0)
	await remote(10252)
	check('en pausa vuelve el protector', await saver() === 1 && await page.evaluate(() => fake.state === 'PAUSED' && host.player.paused))
	await remote(415)
	check('al seguir se saca otra vez', await saver() === 0 && await page.evaluate(() => fake.state === 'PLAYING'))

	// Audio
	await page.evaluate(() => { fake.calls.length = 0; host.player.pickAudio(); [...document.querySelectorAll('.option')].find(e => e.textContent === 'por').onpick() })
	check('cambia el audio sin volver a pedir el video', (await calls()).join() === 'setSelectTrack AUDIO 3' && log.infos.length === 1, (await calls()).join())
	await page.evaluate(() => { fake.calls.length = 0; host.player.toggle(); host.player.pickAudio(); [...document.querySelectorAll('.option')].find(e => e.textContent === 'spa').onpick() })
	check('en pausa espera, porque AVPlay no lo acepta', !(await names()).includes('setSelectTrack'), (await calls()).join())
	await page.evaluate(() => host.player.toggle())
	check('y lo cambia al seguir', await until(() => fake.calls.some(c => c.join() === 'setSelectTrack,AUDIO,2')), (await calls()).join())
	await page.evaluate(() => { fake.failTrack = true; host.player.pickAudio(); [...document.querySelectorAll('.option')].find(e => e.textContent === 'eng').onpick() })
	check('si la tele no puede, se lo pide al servidor con ese audio', await until(() => host.player.stream.method === 'DirectStream') && log.infos[1].AudioStreamIndex === 1 && !log.infos[1].EnableDirectPlay, JSON.stringify(log.infos[1]))
	await running(.3)
	check('en una conversión avisa la resolución antes de preparar', (await calls()).some(c => c === 'setStreamingProperty ADAPTIVE_INFO FIXED_MAX_RESOLUTION=3840x2160'), (await calls()).join())
	await page.evaluate(() => { fake.failTrack = false }); await close()

	// Buscar
	await page.evaluate(() => { fake.options.seekDelay = 400 })
	await play('a', 40000); await running(40)
	const list = await calls()
	check('retoma: busca antes de preparar y no vuelve a buscar', list.indexOf('seekTo 40000') > 0 && list.indexOf('seekTo 40000') < list.indexOf('prepareAsync') && list.filter(c => /seekTo/.test(c)).length === 1, list.join())
	await page.evaluate(() => { fake.calls.length = 0; host.player.seek(60000); host.player.seek(70000); host.player.seek(80000); host.player.toggle(); host.player.toggle() })
	check('mientras busca informa el destino', await page.evaluate(() => host.player.position) === 80000)
	await running(80.2)
	check('varios saltos seguidos: el primero y el último, sin pisarse', (await calls()).filter(c => /seekTo/.test(c)).join() === 'seekTo 60000,seekTo 80000', (await calls()).join())
	await page.evaluate(() => { fake.calls.length = 0; host.player.seek(0) }); await until(() => fake.calls.length && fake.state === 'PLAYING' && host.player.position < 5000)
	check('desde el principio: AVPlay no acepta el cero', (await calls()).join() === 'seekTo 1000', (await calls()).join())
	await page.evaluate(() => { host.player.toggle(); host.player.seek(50000) }); await page.waitForTimeout(1500)
	check('buscar en pausa no arranca', await page.evaluate(() => fake.state === 'PAUSED' && Math.abs(host.player.position - 50000) < 100 && !document.querySelector('.spinner.show')))
	await page.evaluate(() => { fake.calls.length = 0; host.player.seek(30000); host.closePlayer() })
	check('salir mientras busca frena y cierra', (await names()).slice(-2).join() === 'stop,close' && await page.evaluate(() => fake.state === 'NONE' && !document.querySelector('video') && !document.documentElement.classList.contains('video')), (await calls()).join())
	await page.evaluate(() => { fake.options.seekDelay = 0; fake.options.idleSeek = false })
	await play('a', 40000)
	check('si la tele no acepta buscar antes, abre de nuevo y busca después', await running(40) && (await names()).filter(n => n === 'open').length === 2 && log.infos.length === 4, `${(await calls()).join()} ${log.infos.length}`)
	await page.evaluate(() => { fake.options.idleSeek = true })
	await page.evaluate(() => host.player.more())
	const more = await page.evaluate(() => [...document.querySelectorAll('.option')].map(e => e.textContent).join())
	check('no ofrece lo que AVPlay no tiene', !/Velocidad/.test(more) && /Imagen/.test(more), more)
	await page.evaluate(() => { [...document.querySelectorAll('.option')].find(e => e.textContent === 'Imagen').onpick(); [...document.querySelectorAll('.option')].pop().onpick() })
	check('estirar la imagen', await page.evaluate(() => fake.method) === 'PLAYER_DISPLAY_MODE_FULL_SCREEN')
	await close()

	// Segundo plano
	await play('a', 20000); await running(20); log.reports.length = 0
	await hide(true)
	check('al ocultarse guarda el avance y suspende', (await names()).pop() === 'suspend' && await page.evaluate(() => !!host.player) && await saver() === 1)
	await page.waitForTimeout(1500)
	check('oculta no avisa nada más', log.reports.map(r => r[0]).join() === '/Stopped' && log.reports[0][1].PositionTicks >= 2e8, JSON.stringify(log.reports))
	const slept = await page.evaluate(() => host.player.position)
	await hide(false)
	check('al volver sigue donde estaba', await running(slept / 1000) && (await names()).includes('restoreAsync') && log.reports[1][0] === '' && await saver() === 0 && await page.evaluate(() => host.player.position) < slept + 3000, JSON.stringify(log.reports))
	await page.evaluate(() => host.player.toggle()); await hide(true); await hide(false); await page.waitForTimeout(300)
	check('si estaba en pausa, vuelve en pausa', await page.evaluate(() => fake.state === 'PAUSED' && host.player.paused && !document.querySelector('.spinner.show')) && await saver() === 1)
	await page.evaluate(() => host.player.toggle()); await running(20); await page.waitForTimeout(300)
	await page.evaluate(() => { fake.restore = 'mal' }); await hide(true); await hide(false)
	const before = log.infos.length
	check('si no puede restaurar, espera la red y lo pide otra vez igual', await until(() => host.player.loading === false && host.player.reporting && fake.state === 'PLAYING' && host.player.position >= 20000, null, 9000) && log.infos.length === before + 1 && log.infos[before].EnableDirectPlay, `${log.infos.length - before}`)
	await page.evaluate(() => { fake.restore = 'ok' }); await hide(true)
	await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 16 * 60000 }); await hide(false)
	check('si pasó mucho tiempo, vuelve a la pantalla anterior', await page.evaluate(() => !host.player && fake.state === 'NONE'))
	await play('convertido'); await running(.3); log.reports.length = 0; await hide(true); await page.waitForTimeout(300)
	check('una conversión no se suspende: se cierra y se libera', await page.evaluate(() => !host.player && fake.state === 'NONE') && log.reports.some(r => r[0] === '/Stopped'), JSON.stringify(log.reports))
	await hide(false)

	// Errores
	await play('a'); await running(.3); const asked = log.infos.length
	await page.evaluate(() => fake.break('PLAYER_ERROR_CONNECTION_FAILED'))
	check('un corte de red no pide una conversión', await until(() => host.player.cuts === 1) && await until(() => host.player.cuts === 0, null, 9000) && log.infos.length === asked + 1 && log.infos[asked].EnableDirectPlay)
	await page.evaluate(() => fake.break('PLAYER_ERROR_NOT_SUPPORTED_FORMAT'))
	check('un formato que no puede, sí', await until(() => host.player.stream.method === 'DirectStream') && !log.infos[asked + 1].EnableDirectPlay)
	await close()
	await play('a'); await page.evaluate(() => host.closePlayer()); await page.waitForTimeout(500)
	check('salir antes de que abra no deja nada andando', await page.evaluate(() => fake.state === 'NONE' && !document.querySelector('video,object')))

	// Trabas sin aviso
	await page.evaluate(() => { const real = performance.now.bind(performance); window.ahead = 0; performance.now = () => real() + ahead })
	const later = async s => { await page.waitForTimeout(700); await page.evaluate(s => { ahead += s * 1000 }, s); await page.waitForTimeout(700) }
	const spinning = () => page.evaluate(() => !!document.querySelector('.spinner.show'))
	const said = () => page.evaluate(() => document.querySelector('.toast').textContent)
	await play('a', 20000); await running(20.5); let n = log.infos.length
	await page.evaluate(() => fake.freeze()); await later(9)
	check('trabado sin aviso: muestra que está cargando', await spinning() && log.infos.length === n)
	await later(25)
	check('y lo pide otra vez igual, en el mismo lugar', await running(20.3) && log.infos.length === n + 1 && log.infos[n].EnableDirectPlay && !(await spinning()), `${log.infos.length - n}`)
	await page.evaluate(() => host.player.toggle()); await later(120)
	check('en pausa no es una traba', log.infos.length === n + 1 && await page.evaluate(() => host.player.paused))
	await page.evaluate(() => { host.player.toggle() }); await running(20.3)
	await hide(true); await page.evaluate(() => { ahead += 120000 }); await hide(false); await page.waitForTimeout(700)
	check('volver de otra app tampoco', log.infos.length === n + 1 && await running(20.3))
	await page.evaluate(() => { fake.stuck = true; fake.freeze() })
	for (let i = 0; i < 4 && await page.evaluate(() => !!host.player); i++) { await later(31); await until(() => !host.player || host.player.reporting) }
	check('si sigue trabado, avisa y cierra', await page.evaluate(() => !host.player && fake.state === 'NONE') && /se trabó/.test(await said()), await said())
	await page.evaluate(() => { fake.stuck = false })
	await play('a', 110000); await running(110); await page.evaluate(() => host.player.seek(119000)); await running(119); n = log.infos.length
	await page.evaluate(() => fake.freeze()); await later(31)
	check('trabado en el final, termina', await page.evaluate(() => !host.player) && log.infos.length === n)
	await page.evaluate(() => { fake.hang = true }); n = log.infos.length
	await page.evaluate(() => host.play({ id: 'a', type: 'Movie', positionMs: 0 })); await until(() => host.player && host.player.video)
	await page.evaluate(() => host.player.restart(1)); await until(() => !host.player.loading && host.player.mode === 1)
	await later(50); check('una conversión que tarda tiene un minuto', await page.evaluate(() => host.player.mode === 1))
	await later(12); check('si no arranca, prueba con otra forma', await until(() => !host.player.loading && host.player.mode === 2))
	await later(62); check('y si tampoco, avisa y cierra', await page.evaluate(() => !host.player) && /no arrancó/.test(await said()), await said())
	await page.evaluate(() => { fake.hang = false })

	// Diagnóstico
	await play('a', 20000); await running(20); await close()
	await page.evaluate(() => { Promise.reject(new Error('falló http://192.168.1.50:1234/x?ApiKey=secreto en 192.168.1.50')) }); expected.push('falló')
	await page.evaluate(() => host.showTab('tab_settings'))
	await page.evaluate(() => { host.top.at(host.top.rows.length - 1) }); await remote(13)
	const text = await page.evaluate(() => document.querySelector('.diagnostics').innerText)
	check('muestra tele, última reproducción y problemas', ['Samsung QN55Q80CAGXZD', 'Tizen 8', '4K', 'archivo original', 'arrancó en', 'H264 640×360', 'se trabó', 'no arrancó', 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT'].every(x => text.includes(x)), text)
	check('sin direcciones, credenciales ni títulos', !/192\.168|127\.0|secreto|ApiKey|Película/.test(text + await page.evaluate(() => localStorage.getItem('diagnostics'))), text)
	check('entra en una pantalla', await page.evaluate(() => { const e = document.querySelector('.diagnostics'); return e.scrollHeight <= e.clientHeight && [...e.querySelectorAll('.setting')].every(r => r.scrollWidth <= r.clientWidth) }), await page.evaluate(() => `${document.querySelector('.diagnostics').scrollHeight}`))
	await shot('diagnostico')
	await page.evaluate(() => host.top.at(host.top.rows.length - 1)); await remote(13)
	check('se puede borrar', await page.evaluate(() => /Ninguno/.test(document.querySelector('.diagnostics').innerText)))
	await remote(10009)
	check('Volver deja en la misma fila de Ajustes', await page.evaluate(() => host.pages.length === 1 && document.querySelector('.on').textContent) === 'Diagnóstico')
} catch (e) { fail(e) }
server.close()
await end()
