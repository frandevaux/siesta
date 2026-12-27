// Dibuja el ícono en la medida que usa Samsung, con el mismo sillón que el de LG
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 512, height: 423 } })
await p.setContent(`<style>body{margin:0;background:#000;height:423px;display:flex;align-items:center;justify-content:center}</style>
<svg width="250" height="218" viewBox="84 92 152 134" fill="#f5f5f7"><rect x="115" y="93" width="90" height="87" rx="20"/><rect x="112" y="187" width="96" height="38" rx="14"/><rect x="85" y="150" width="21" height="75" rx="10.5"/><rect x="214" y="150" width="21" height="75" rx="10.5"/></svg>`)
await p.screenshot({ path: 'app/icon.png' })
await b.close()
