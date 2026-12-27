// Una red de mentira para probar la búsqueda de servidores sin salir de esta máquina: los pedidos del canal llegan acá con
// la dirección original en la ruta (/http/192.168.1.50:8096/…). Donde no hay nadie, nadie contesta, como en una red real.
import dgram from 'node:dgram'
import http from 'node:http'

/** hosts: { 'dirección:puerto': { id, name, delay } }; broadcast: lo que contesta la difusión, [{ Address, Id, Name }]. */
export async function network(hosts, broadcast = []) {
	const n = { asked: [], shouts: [], most: 0 }
	let open = 0
	const server = http.createServer((req, res) => {
		const [, , host, ...rest] = req.url.split('/')
		n.asked.push(host)
		n.most = Math.max(n.most, ++open)
		res.on('close', () => open--)
		const it = hosts[host]
		if (!it) return
		const path = '/' + rest.join('/').toLowerCase()
		const body = it.text ?? (path === '/system/info/public' ? JSON.stringify({ Id: it.id, ServerName: it.name })
			: path === '/quickconnect/initiate' ? JSON.stringify({ Code: '123456', Secret: 'secreto' }) : JSON.stringify({ Authenticated: false }))
		setTimeout(() => res.end(body), it.delay ?? 0)
	})
	await new Promise(r => server.listen(0, '127.0.0.1', r))
	const udp = dgram.createSocket('udp4')
	udp.on('message', (text, from) => {
		n.shouts.push(String(text))
		for (const b of broadcast) udp.send(typeof b === 'string' ? b : JSON.stringify(b), from.port, from.address)
	})
	await new Promise(r => udp.bind(0, '127.0.0.1', r))
	n.url = `http://127.0.0.1:${server.address().port}`
	n.udp = udp.address().port
	n.close = () => { udp.close(); server.closeAllConnections(); return new Promise(r => server.close(r)) }
	return n
}
