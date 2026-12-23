// Dibuja la pantalla de carga con el ícono y la tipografía de la app
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
await p.goto(`file://${resolve('app/index.html')}`)
await p.setContent(`<style>@font-face{font-family:D;src:url(file://${resolve('app/fonts/inter_display_bold.ttf')})}
body{margin:0;background:#000;height:1080px;display:flex;align-items:center;justify-content:center;color:#f5f5f7;font:700 150px D}
svg{margin-right:56px}</style><svg width="190" height="166" viewBox="84 92 152 134" fill="#f5f5f7"><rect x="115" y="93" width="90" height="87" rx="20"/><rect x="112" y="187" width="96" height="38" rx="14"/><rect x="85" y="150" width="21" height="75" rx="10.5"/><rect x="214" y="150" width="21" height="75" rx="10.5"/></svg>Siesta`)
await p.evaluate(() => document.fonts.load('700 150px D'))
await p.screenshot({ path: 'app/splash.png' })
await b.close()
