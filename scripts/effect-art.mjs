// Снимки эффектов на стандартном герое: src/data/effect-art/<КОД>.webp (читает src/components/shop/EffectArt.tsx).
// Они стоят на карточке с первого кадра, пока не готов снимок на своём герое, и там, где 3D нет вовсе.
//
//   DIST=<папка показа> node scripts/effect-art.mjs [регулярка кодов]
// Показ — `vite build --mode development` и `scripts/export-preview-files.mjs` (как в item-art-pack.mjs).
// HEROES=<file> — who shows what: {"<code of the thing without a colour>": "<id of the hero>"}, the heroes themselves are in
// t/heroes/r1/heroes.json on the CDN. A thing that is not in the table stops the run: a card with the old hero must not slip in.
// OUT=<folder> — put the pictures there and leave the build alone.
// PLAYWRIGHT=<папка playwright-core>, CHROME=<файл chrome-headless-shell>. Пересобирать, когда в каталоге появились эффекты.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = process.env.OUT ? resolve(process.env.OUT) : fileURLToPath(new URL('../src/data/effect-art', import.meta.url))
const dist = resolve(process.env.DIST ?? '')
if (!existsSync(join(dist, 'index.html'))) throw new Error('DIST: нет показа в ' + dist)
const only = new RegExp(process.argv[2] ?? '.')

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (path.startsWith('/papi/')) {
    if (req.method !== 'GET') return res.writeHead(204).end()
    const r = await fetch('https://api.millida.net' + req.url.slice(5)).catch(() => null)
    if (!r) return res.writeHead(502).end()
    return res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' }).end(Buffer.from(await r.arrayBuffer()))
  }
  const file = join(dist, path === '/' ? 'index.html' : decodeURIComponent(path))
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
/** A server has no card: the processor draws the same picture, only slower. */
const GPU = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', ...GPU] })
const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
await page.goto('http://127.0.0.1:' + server.address().port + '/?preview&bake', { waitUntil: 'load' })
await page.waitForFunction(() => window.__bake)
await page.waitForTimeout(4000)

const catalog = (await fetch('https://api.millida.net/v2/cosmetics/catalog').then((r) => r.json())).items
const codes = catalog
  .filter((c) => c.slot === 'EFFECT' && !c.staffOnly)
  .flatMap((c) => {
    const colours = (c.variants ?? []).filter((v) => v?.name)
    return [c.id, ...(colours.length > 1 ? colours.map((v) => v.code || c.id + '~' + v.name) : [])]
  })
  .filter((code) => only.test(code))
let heroOf = () => undefined
if (process.env.HEROES) {
  const table = JSON.parse(readFileSync(process.env.HEROES, 'utf8'))
  const heroes = new Map((await fetch('https://cdn.millida.net/t/heroes/r1/heroes.json').then((r) => r.json())).heroes.map((h) => [h.id, { skin: h.url, slim: h.model === 'slim' }]))
  heroOf = (code) => heroes.get(table[code.split('~')[0]])
  const orphans = codes.filter((c) => !heroOf(c))
  if (orphans.length) throw new Error('HEROES: no hero for ' + orphans.join(' '))
}
mkdirSync(OUT, { recursive: true })
let total = 0
const missed = []
// Без движения мыши лаунчер засыпает и кадров не рисует (src/lib/renderGate.ts): на сервере один снимок бывает дольше минуты.
const hand = setInterval(() => void page.mouse.move(2, 2 + Math.random() * 4).catch(() => {}), 5000)
for (const code of codes) {
  const webp = await page.evaluate(([c, hero]) => window.__bake.effect(c, hero), [code, heroOf(code)]).catch(() => null)
  if (!webp) {
    missed.push(code)
    continue
  }
  const bytes = Buffer.from(webp, 'base64')
  total += bytes.length
  writeFileSync(join(OUT, code.replace('~', '__') + '.webp'), bytes)
}
clearInterval(hand)
await browser.close()
server.close()
console.log(`${codes.length - missed.length}/${codes.length}, ${Math.round(total / 1024)} KB` + (missed.length ? '\nmissed: ' + missed.join(' ') : ''))
