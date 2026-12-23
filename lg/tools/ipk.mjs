// Nombre fijo para el release, sin la versión
import { copyFileSync, readFileSync } from 'node:fs'
const { id, version } = JSON.parse(readFileSync('app/appinfo.json', 'utf8'))
copyFileSync(`dist/${id}_${version}_all.ipk`, 'dist/siesta-lg.ipk')
