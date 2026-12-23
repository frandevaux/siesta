// Idioma por defecto del audio y los subtítulos, contra el mismo simulador. Uso: npm run e2e:languages
process.env.SUITE = 'idiomas'
await import('./player.mjs')
