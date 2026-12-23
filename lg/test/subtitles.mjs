// Que nada tape los subtítulos, contra el mismo simulador. Uso: npm run e2e:subtitles
process.env.SUITE = 'subtitulos'
await import('./player.mjs')
