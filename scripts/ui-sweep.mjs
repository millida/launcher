// Walks every launcher screen in a headless browser and reports what a player would call broken:
//   contrast — a label or an icon that merges with its background, at rest or under the cursor;
//   overlap  — two buttons drawn over each other, at rest or under the cursor;
//   image    — a picture cut by its frame or by the edge of its card;
//   text     — a label cut in the middle or sticking out of its button.
//
// Needs a running preview (vite or a served build) and playwright-core, no install into the repo:
//   PLAYWRIGHT=<path to playwright-core/index.mjs> CHROME=<headless shell> \
//   node scripts/ui-sweep.mjs [--url http://127.0.0.1:5193/?preview=user] [--out dir]
//     [--screens play,rubies] [--sizes 980x640,1280x800] [--no-hover] [--3d] [--lang ru-RU] [--windows]
// WebGL is off unless --3d is given: software 3D takes several cores for the whole run, and nothing here measures a canvas.
// Writes <out>/report.json, <out>/report.html and a crop per finding. Exit code 1 when there are findings.
// Muted, one tab, nothing is clicked except tabs: the sweep only moves the cursor.
// --windows also presses one element of every look and checks the window it opens. Requests that could
// change anything (everything but GET) are cut off for such a run, so no press buys, sends or deletes.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CONTRAST_MIN, decodePng, inkContrast } from './lib/ui-sweep-pixels.mjs'
import { collectPage, installSweep } from './lib/ui-sweep-page.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : process.argv[i + 1]
}
const BASE = arg('url', 'http://127.0.0.1:5193/?preview=user')
const OUT = resolve(arg('out', 'ui-sweep-out'))
const SIZES = arg('sizes', '980x640,1280x800').split(',').map((s) => s.split('x').map(Number))
const SCREENS = arg('screens', 'play,playhub,rubies,skins,friends,settings,chat,hosting,top,servers,mods,builds,plus,premium,profile').split(',')
/** The language decides the length of every label: ru by default, `--lang de-DE` for the longest ones. */
const LANG = arg('lang', 'ru-RU')
const HOVER = !process.argv.includes('--no-hover')
const WINDOWS = process.argv.includes('--windows')
/** One element per look: ten equal cards need one hover, not ten. */
const PER_LOOK = 2
const HOVER_SETTLE_MS = 320

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME,
  args: ['--mute-audio', '--hide-scrollbars', ...(process.argv.includes('--3d') ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-3d-apis'])],
})

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const findings = []
const seen = new Set()
const failures = []

const clampClip = (r, [w, h], pad = 0) => {
  const x = Math.max(0, Math.floor(r.x - pad))
  const y = Math.max(0, Math.floor(r.y - pad))
  const x2 = Math.min(w, Math.ceil(r.x + r.w + pad))
  const y2 = Math.min(h, Math.ceil(r.y + r.h + pad))
  return x2 - x < 2 || y2 - y < 2 ? null : { x, y, width: x2 - x, height: y2 - y }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** Written after every screen: a run stopped halfway still says what it saw. */
function writeReport() {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ base: BASE, findings, failures }, null, 1))
  writeFileSync(
    join(OUT, 'report.html'),
    `<!doctype html><meta charset="utf-8"><title>Обход экранов</title><style>body{background:#16181c;color:#ddd;font:14px/1.4 system-ui;margin:24px}img{max-width:560px;display:block;margin:6px 0;background:#000}article{margin:0 0 28px}code{color:#9ab}</style><h1>${findings.length} находок</h1>` +
      failures.map((f) => `<p>Ошибка страницы: ${esc(f.screen)} ${esc(f.size)} — ${esc(f.error)}</p>`).join('') +
      findings.map((f, i) => `<article><b>${i + 1}. ${esc(f.kind)}</b> · ${esc(f.screen)} · ${esc(f.size)} · ${esc(f.state)}<br>${esc(f.text)} — ${esc(f.detail)}<br><code>${esc(f.sel)}${f.other ? ' × ' + esc(f.other) : ''}</code>${f.shot ? `<img src="${esc(f.shot)}">` : ''}</article>`).join(''),
  )
}

async function report(page, size, screen, state, f) {
  // Seen at rest is not news under the cursor, and the same pair may come in either order.
  const key = [screen, f.kind, ...[f.sel, f.other || ''].sort()].join('|')
  if (seen.has(key)) return
  seen.add(key)
  const file = `${String(findings.length + 1).padStart(3, '0')}-${screen.replace(/[^\p{L}\d]+/gu, '_')}-${f.kind}.png`
  const clip = clampClip(f.rect, size, 110)
  if (clip) {
    await page.evaluate((r) => window.__sweep.frame(r), f.rect)
    await page.screenshot({ path: join(OUT, file), clip }).catch(() => {})
    await page.evaluate(() => window.__sweep.frame(null))
  }
  findings.push({ ...f, screen, state, size: size.join('×'), shot: clip ? file : '' })
}

/** Screenshot with and without the glyphs of the marked element: what differs is the label itself. */
async function inkPair(page, clip) {
  const a = decodePng(await page.screenshot({ clip, animations: 'allow' }))
  await page.evaluate(() => window.__sweep.hideInk(true))
  const b = decodePng(await page.screenshot({ clip, animations: 'allow' }))
  await page.evaluate(() => window.__sweep.hideInk(false))
  return [a, b]
}

async function checkInk(page, size, screen, state, id) {
  const inks = await page.evaluate((i) => window.__sweep.inks(i), id)
  if (!inks.length) return
  const box = inks.reduce((r, k) => ({ x: Math.min(r.x, k.x), y: Math.min(r.y, k.y), x2: Math.max(r.x2, k.x + k.w), y2: Math.max(r.y2, k.y + k.h) }), { x: 1e9, y: 1e9, x2: 0, y2: 0 })
  const clip = clampClip({ x: box.x, y: box.y, w: box.x2 - box.x, h: box.y2 - box.y }, size, 2)
  if (!clip) return
  await page.evaluate((i) => window.__sweep.mark(i), id)
  const [withInk, without] = await inkPair(page, clip)
  for (const k of inks) {
    const r = { x: k.x - clip.x, y: k.y - clip.y, w: k.w, h: k.h }
    const ratio = inkContrast(withInk, without, r)
    if (ratio !== null && ratio < CONTRAST_MIN)
      await report(page, size, screen, state, { kind: 'contrast', sel: k.sel, text: k.text, rect: k, detail: `контраст ${ratio.toFixed(2)}` })
  }
}

async function sweepView(page, size, screen) {
  const list = await page.evaluate(() => window.__sweep.scan())
  for (const f of await page.evaluate(collectPage, null)) await report(page, size, screen, 'rest', f)
  const looks = new Map()
  for (const el of list) {
    const n = looks.get(el.look) || 0
    if (n >= PER_LOOK) continue
    looks.set(el.look, n + 1)
    const at = await page.evaluate((i) => window.__sweep.reveal(i), el.id)
    if (!at) continue
    await page.mouse.move(1, 1)
    // What the previous element showed under the cursor is still fading out.
    await page.waitForTimeout(140)
    for (const f of await page.evaluate(collectPage, el.id)) await report(page, size, screen, 'rest', f)
    await checkInk(page, size, screen, 'rest', el.id)
    if (!HOVER) continue
    await page.mouse.move(at.x, at.y)
    await page.waitForTimeout(HOVER_SETTLE_MS)
    for (const f of await page.evaluate(collectPage, el.id)) await report(page, size, screen, 'наведение: ' + (el.text || el.sel), f)
    await checkInk(page, size, screen, 'наведение: ' + (el.text || el.sel), el.id)
  }
}

async function openScreen(page, screen) {
  await page.goto(BASE + (screen === 'play' ? '' : '&open=' + screen), { waitUntil: 'load' })
  await page.waitForFunction(() => !document.querySelector('#boot') || document.querySelector('#boot').classList.contains('gone'), null, { timeout: 20_000 }).catch(() => {})
  await page.waitForTimeout(5000)
  // Never press Escape here: outside the lobby it means «back» and the sweep would check the lobby again.
  await page.waitForFunction(() => !document.querySelector('.welcome-body'), null, { timeout: 15_000 }).catch(() => {})
}

/** Every window the screen can open, once per run: the same window opens from many places. */
const windowsSeen = new Set()
async function sweepWindows(page, size, screen) {
  const resting = (await page.evaluate(() => window.__sweep.layer()))?.sig
  for (const opener of await page.evaluate(() => window.__sweep.openers())) {
    if (!(await page.evaluate((l) => window.__sweep.press(l), opener.look).catch(() => false))) continue
    await page.waitForTimeout(1100)
    const layer = await page.evaluate(() => window.__sweep.layer()).catch(() => null)
    const key = layer && `${size[0]}|${layer.sig}|${layer.title}`
    if (layer && layer.sig !== resting && !windowsSeen.has(key)) {
      windowsSeen.add(key)
      const name = `${screen} → ${opener.text.slice(0, 24)} → ${layer.title}`
      await page.waitForTimeout(900)
      await page.screenshot({ path: join(OUT, `window-${String(windowsSeen.size).padStart(2, '0')}-${screen}-${size[0]}.png`) })
      console.log(`  окно ${windowsSeen.size}: ${name}`)
      await sweepView(page, size, name)
    }
    // Back to a known state: a press may have left the screen or changed it without a window.
    await openScreen(page, screen)
  }
}

for (const size of SIZES) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: LANG })
  await context.addInitScript(installSweep)
  if (WINDOWS) await context.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()))
  for (const screen of SCREENS) {
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    page.on('pageerror', (e) => failures.push({ screen, size: size.join('×'), error: e.message.slice(0, 300) }))
    page.on('dialog', (d) => void d.dismiss())
    const started = Date.now()
    try {
      await openScreen(page, screen)
      await page.screenshot({ path: join(OUT, `screen-${screen}-${size[0]}.png`) })
      await sweepView(page, size, screen)
      const tabs = await page.evaluate(() => window.__sweep.tabs())
      for (const tab of tabs) {
        if (!(await page.evaluate((t) => window.__sweep.openTab(t), tab))) continue
        await page.waitForTimeout(1200)
        await page.screenshot({ path: join(OUT, `screen-${screen}-${tab.n}-${size[0]}.png`) })
        await sweepView(page, size, `${screen}/${tab.text}`)
      }
      if (WINDOWS) {
        await openScreen(page, screen)
        await sweepWindows(page, size, screen)
      }
    } catch (e) {
      failures.push({ screen, size: size.join('×'), error: String(e).slice(0, 300) })
    }
    console.log(`${size.join('×')} ${screen}: ${findings.filter((f) => f.size === size.join('×') && f.screen.split('/')[0] === screen).length} находок, ${Math.round((Date.now() - started) / 1000)} с`)
    writeReport()
    await page.close()
  }
  await context.close()
}
await browser.close()

const byKind = Object.groupBy(findings, (f) => f.kind)
console.log(`Итого ${findings.length}: ${Object.entries(byKind).map(([k, v]) => k + ' ' + v.length).join(', ') || 'чисто'}; ошибок страниц ${failures.length}. ${join(OUT, 'report.html')}`)
process.exit(findings.length || failures.length ? 1 : 0)
