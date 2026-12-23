// Fila de mezclas, temporizador y sincronización de subtítulos, contra el mismo simulador. Uso: npm run e2e:ambient
process.env.SUITE = 'ambient'
await import('./player.mjs')
