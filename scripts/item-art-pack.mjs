// Пачка картинок магазина: src/data/item-art/items.bin (читает src/lib/itemPack.ts, формат — src/lib/itemPackFile.ts).
// В неё идут превью каталога с CDN и объёмные снимки крыльев, плащей, питомцев и вещей за спиной, снятые той же сценой,
// что и живой снимок карточки (src/lib/itemArt.ts). В WebP их сжимает scripts/item-art-pack.py (python3, Pillow): у канваса
// Chrome те же превью выходят вдвое тяжелее.
//
// Каждая картинка доводится и проверяется на фоне своей карточки (src/lib/pictureCheck.ts): тёмная осветляется, слившаяся с фоном
// получает кромку, обрезанное, мелкое или пустое превью каталога заменяет свой снимок вещи без манекена. Замеры лежат рядом с пачкой
// (scripts/item-art-check.json), по ним src/lib/itemPackCheck.test.ts не пускает в сборку плохую картинку.
//
// Одной командой (минут пять): собрать показ во временную папку, поднять его на свободном порту, снять, сжать, убрать за собой.
//   bun run pack:items
// Нужны playwright-core и Chrome: PLAYWRIGHT=<папка playwright-core>, CHROME=<файл chrome-headless-shell>; без CHROME — тот, что
// поставил Playwright. KEEP=<папка> — оставить картинки до и после для просмотра. PREVIEWS=<папка> — превью с диска вместо CDN (имя файла — адрес без https://, знаки кроме [\w.~-] → _).
//
// REUSE=1 — переснять только то, что в каталоге сменилось или добавилось: остальное берётся из нынешней пачки байт в байт (минута
// вместо пяти). Годится, пока не менялись сцена снимка (itemArt.ts) и доводка (pictureCheck.ts).
//
// DELTA=<folder> — a pack for the launchers already out: only what neither the pack of the build nor the packs on the CDN have goes
// into <folder>/<hash>.bin, and <folder>/index.json is the live index with the new file added. Put the .bin first, the index after it,
// both into cosmetics/previews/pack/<ART_VER>/ next to the previews. The pack of the build does not change.
// NEXT=<file> — {"<code>": "<address of the new preview>"}: pictures that are on the CDN but not in the catalog yet, so the pack is
// there before the catalog changes. CATALOG=<file> — the whole catalog as it is going to be, in the form the service answers
// ({"items": […]}): for new things and new colours, their models and textures are already on the CDN. ONLY=<regular expression of codes> with DELTA takes those things again.
//
// Когда пересобирать: перед выпуском, если в каталог добавились вещи, у вещи сменилась картинка или вырос ART_VER. Чего в пачке нет
// или что с тех пор перерисовали, лаунчер показывает прежним путём (CDN и живой снимок): устаревшая пачка ничего не ломает.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freshFiles, packReader, pictureId, previewKey } from '../src/lib/itemPackFile.ts'
import { recommend } from '../src/lib/recommend.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src/data/item-art/items.bin')
/** Крупнее не кладём: у знамён превью — лента 1920×250, а карточка показывает объёмный снимок. */
const MAX_SIDE = 640

const work = mkdtempSync(join(tmpdir(), 'item-art-'))
const dist = join(work, 'dist')
process.on('exit', () => rmSync(work, { recursive: true, force: true }))
const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } })
  if (r.status !== 0) throw new Error(cmd + ' ' + args[0] + ': ' + r.status)
}
// Сборка показа: в ней есть window.__bake (src/preview.ts), а модели вещей лежат рядом файлами. Первый раз пачки ещё нет.
if (!existsSync(OUT)) {
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, '')
}
console.log('build')
run(join(ROOT, 'node_modules/.bin/vite'), ['build', '--mode', 'development', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { NODE_ENV: 'development' })
run(process.execPath, [join(ROOT, 'scripts/export-preview-files.mjs'), dist])

const COMING = process.env.CATALOG ? readFileSync(process.env.CATALOG, 'utf8') : null
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = http.createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (path.startsWith('/papi/')) {
    if (req.method !== 'GET') return res.writeHead(204).end()
    if (COMING && /\/cosmetics\/catalog$/.test(path)) return res.writeHead(200, { 'content-type': 'application/json' }).end(COMING)
    return https
      .get('https://api.millida.net' + req.url.slice(5), { headers: { accept: 'application/json' } }, (r) => (res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] ?? 'application/json' }), r.pipe(res)))
      .on('error', () => res.writeHead(502).end())
  }
  const file = join(dist, path === '/' ? 'index.html' : decodeURIComponent(path))
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const base = 'http://127.0.0.1:' + server.address().port

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
/** На сервере видеокарты нет: рисует процессор, картинка та же (сверено по точкам 24.12.2026). */
const GPU = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', ...GPU] })
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 900, height: 700 } })
page.on('pageerror', (e) => console.log('page error: ' + String(e.stack ?? e).slice(0, 500)))
// CDN отдаёт браузеру текстуру, пережатую в WebP с потерями (цвета соседних точек смазаны, на модели это грязь): просим PNG.
const textures = new Map()
await page.route(/cdn\.millida\.(net|trade)\/cosmetics\//, async (route) => {
  const url = route.request().url()
  if (!textures.has(url)) textures.set(url, fetch(url, { headers: { accept: 'image/png' } }).then(async (r) => [r.status, r.headers.get('content-type') ?? 'image/png', Buffer.from(await r.arrayBuffer())]))
  try {
    const [status, type, body] = await textures.get(url)
    await route.fulfill({ status, body, headers: { 'content-type': type, 'access-control-allow-origin': '*' } })
  } catch {
    textures.delete(url)
    await route.abort()
  }
})
await page.goto(base + '/?preview&bake', { waitUntil: 'load' })
await page.waitForFunction(() => window.__bake)
await page.waitForTimeout(4000)
const catalog = (COMING ? JSON.parse(COMING) : await fetch('https://api.millida.net/v2/cosmetics/catalog').then((r) => r.json())).items
if (process.env.NEXT) {
  const next = JSON.parse(readFileSync(process.env.NEXT, 'utf8'))
  const left = new Set(Object.keys(next))
  const renew = (x, code) => next[code] && ((x.preview = next[code]), left.delete(code))
  for (const c of catalog) {
    renew(c, c.id)
    for (const v of c.variants ?? []) if (v) renew(v, v.code || c.id + '~' + v.name)
  }
  if (left.size) throw new Error('NEXT: not in the catalog: ' + [...left].join(' '))
}
const { art, flat, mounts } = await page.evaluate((slots) => ({ art: window.__bake.art, flat: window.__bake.flat, mounts: Object.fromEntries(slots.map((s) => [s, window.__bake.mount(s)])) }), [...new Set(catalog.map((c) => c.slot))])
/** Щенок и вещи ART_FLAT снимком не рисуются (itemArtLazy.ts). */
const NO_SHOT = new Set([...flat, 'PUPPY'])
const RANK = ['COMMON', 'RARE', 'EPIC', 'LEGEND', 'RELIC']
const rank = (r) => Math.max(0, RANK.findIndex((x) => String(r || '').toUpperCase().startsWith(x)))
const ordered = recommend(catalog, { sales: (c) => c.sold30d ?? c.sales30d ?? 0, released: (c) => c.releasedAt ?? '', rank: (c) => rank(c.rarity), epicRank: 2 })

/** Сначала то, что показывает сетка магазина (по карточке на вещь, порядок «Рекомендуем»), потом остальные расцветки. */
const first = []
const rest = []
const known = new Set()
/** Что известно о вещи картинке: слот, модель, редкость (фон карточки), картинка и карта свечения своей расцветки. */
const about = (c, code) => {
  const v = (c.variants ?? []).find((x) => x && x.code === code)
  return { code, slot: c.slot, rarity: v?.rarity ?? c.rarity, model: c.model, texture: v?.texture ?? c.texture, glow: !!(v?.emissive ?? c.emissive) }
}
const preview = (list, url, code, c) => {
  if (!url || known.has('p' + url)) return
  known.add('p' + url)
  list.push({ kind: 'p', key: previewKey(url), url, ...about(c, code) })
}
const shot = (list, code, of, c) => {
  if (known.has('a' + code) || NO_SHOT.has(code.split('~')[0])) return
  known.add('a' + code)
  list.push({ kind: 'a', key: code, of: of ? previewKey(of) : undefined, ...about(c, code) })
}
for (const c of ordered) {
  if (c.staffOnly) continue
  const colours = (c.variants ?? []).filter((v) => v && v.name)
  const solo = mounts[c.slot] === 'solo' && !!c.model
  const own = colours.length > 1 ? colours : []
  const codeOf = (v) => v.code || c.id + '~' + v.name
  own.forEach((v, i) => preview(i ? rest : first, v.preview ?? c.preview, codeOf(v), c))
  preview(first, c.preview, c.id, c)
  if (!solo) continue
  // Расцветку без своей картинки карточка перекрашивает из общей, снимок ей не нужен.
  own.forEach((v, i) => (v.preview || !i || !v.color) && shot(i ? rest : first, codeOf(v), v.preview ?? c.preview, c))
  shot(first, c.id, c.preview, c)
}
const jobs = [...first, ...rest]

const fileOf = (url) => join(process.env.PREVIEWS ?? '', url.replace(/^https?:\/\//, '').replace(/[^\w.~-]/g, '_'))
async function png(url) {
  if (process.env.PREVIEWS && existsSync(fileOf(url))) return readFileSync(fileOf(url))
  const r = await fetch(url, { headers: { accept: 'image/png' }, signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new Error(String(r.status))
  return Buffer.from(await r.arrayBuffer())
}

/** Снимок вещи в странице, base64: card — как на карточке, bare — без манекена, shade — на тёмной фигуре. */
const shotOf = (code, kind) =>
  page.evaluate(
    async ([code, kind]) => {
      const wait = new Promise((ok) => setTimeout(ok, 20_000, null))
      // Текстура с CDN порой едет дольше, чем её ждёт снимок: к повтору она уже в кэше.
      const tries = async () => (await window.__bake.shoot(code, kind)) ?? (await window.__bake.shoot(code, kind)) ?? (await window.__bake.shoot(code, kind)) ?? window.__bake.shoot(code, kind)
      const url = await Promise.race([tries(), wait])
      if (!url) return null
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
      let s = ''
      for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
      return btoa(s)
    },
    [code, kind],
  )
const finish = (png, job, own, glow = false, enlarge = false) => page.evaluate((a) => window.__bake.finish(...a), [png, job.rarity, own, glow, enlarge])
/** Лента кадров: превью каталога снято с первого кадра, у молний он почти пустой. */
const moves = new Map()
const moving = (job) => {
  const key = job.model + ' ' + job.texture
  if (!moves.has(key)) moves.set(key, page.evaluate(([m, t]) => window.__bake.moving(m, t).catch(() => false), [job.model, job.texture]))
  return moves.get(key)
}
/** Эти изъяны каталога снимаются заново; тёмную и слившуюся с фоном картинку доводит finish. */
const RESHOOT = new Set(['пустая', 'обрезана краем', 'мелкая'])
/** Вещь из одних разрядов и искр занимает меньше этой доли своего прямоугольника. */
const SPARSE = 0.45

/** Свой снимок: светящаяся вещь из обрывков получает ореол, а костюм из них — ещё и фигуру под ним. */
async function ownShot(job, kind) {
  let raw = await shotOf(job.code, kind)
  if (!raw) return null
  const plain = await finish(raw, job, true)
  if (!job.glow || plain.fill >= SPARSE) return { ...plain, raw }
  if (job.slot === 'FULL_BODY') raw = (await shotOf(job.code, 'shade')) ?? raw
  return { ...(await finish(raw, job, true, true)), raw }
}

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null
/** Картинки нынешней пачки: вид и ключ → превью снимка, байты и замер. */
const kept = new Map()
if (process.env.REUSE) {
  const checks = JSON.parse(readFileSync(join(ROOT, 'scripts/item-art-check.json'), 'utf8'))
  const reader = packReader(
    (h) => {
      if (h.art !== art) throw new Error('REUSE: в пачке другой ракурс снимков')
    },
    ([key, , kind, of], data) => checks[kind + key] && kept.set(kind + previewKey(key), { of: of && previewKey(of), data: Buffer.from(data), check: checks[kind + key] }),
  )
  reader.push(new Uint8Array(readFileSync(OUT)))
  if (!reader.whole()) throw new Error('REUSE: пачка неполная')
}
/** DELTA: what the launchers already have, from the build or from the CDN. */
const DELTA = process.env.DELTA
const have = new Set()
let live = { v: 1, packs: [] }
if (DELTA) {
  const r = await fetch(`https://cdn.millida.net/t/cosmetics/previews/pack/${art}/index.json?t=${Date.now()}`)
  // Only a clear «no such file» means the first pack: an index written over an unread one would lose the packs before it.
  if (r.ok) live = await r.json()
  else if (r.status !== 404) throw new Error('DELTA: the index on the CDN answered ' + r.status)
  for (const id of freshFiles(live).keys()) have.add(id)
  packReader((h) => h.art === art && h.rows.forEach(([key, , kind, of]) => have.add(pictureId(kind, key, of))), () => {}).push(new Uint8Array(readFileSync(OUT)))
}
const rows = []
const skipped = []
const bad = []
let reshot = 0
if (process.env.KEEP) for (const d of ['before', 'after']) mkdirSync(join(process.env.KEEP, d), { recursive: true })
const keep = (dir, job, b64) => process.env.KEEP && writeFileSync(join(process.env.KEEP, dir, job.kind + '-' + job.code + '.png'), Buffer.from(b64, 'base64'))
for (const [n, job] of jobs.entries()) {
  if (only ? !only.test(job.code) : have.has(pictureId(job.kind, job.key, job.of))) continue
  const had = kept.get(job.kind + job.key)
  if (had && (had.of ?? '') === (job.of ?? '')) {
    writeFileSync(join(work, n + '.webp'), had.data)
    rows.push({ file: n + '.webp', key: job.key, kind: job.kind, of: job.of, check: had.check })
    continue
  }
  const began = Date.now()
  // Без движения мыши лаунчер через минуту засыпает и кадров не рисует (src/lib/renderGate.ts).
  if (n % 20 === 0) await page.mouse.move(2, 2 + (n % 40) / 10)
  try {
    let done = null
    let own = job.kind === 'a'
    if (own) {
      done = await ownShot(job, 'card')
      if (done) keep('before', job, done.raw)
    } else {
      const raw = (await png(job.url)).toString('base64')
      keep('before', job, raw)
      done = await finish(raw, job, false)
      const mount = mounts[job.slot]
      const shootable = job.model && job.texture && (mount === 'head' || mount === 'body')
      const alive = shootable && (job.glow || (await moving(job)))
      if (alive || (job.model && done.faults.some((f) => RESHOOT.has(f)))) {
        const mine = await ownShot(job, 'bare')
        const broken = (d) => d.faults.filter((f) => RESHOOT.has(f)).length
        if (mine && (alive ? broken(mine) <= broken(done) : broken(mine) < broken(done))) {
          done = mine
          own = true
          reshot++
        }
      }
      if (done.faults.includes('мелкая')) done = await finish(raw, job, false, false, true)
    }
    if (!done) skipped.push(job.kind + ' ' + job.key)
    else {
      keep('after', job, done.png)
      const faulty = done.faults.length > 0 && done.max <= MAX_SIDE
      if (faulty) bad.push(`${job.kind} ${job.code} (${job.slot}): ${done.faults.join(', ')} ${JSON.stringify(done.stats)}`)
      // Nothing checks a pack on its way to the CDN: a bad picture stays out of it, the launcher shows the thing the former way.
      if (faulty && DELTA) continue
      writeFileSync(join(work, n + '.png'), Buffer.from(done.png, 'base64'))
      rows.push({ file: n + '.png', key: job.key, kind: job.kind, of: job.of, code: job.code, own, stats: done.stats })
    }
  } catch (e) {
    skipped.push(job.kind + ' ' + job.key + ' ' + String(e.message ?? e).split('\n')[0])
  }
  if (Date.now() - began > 3000) console.log(`slow ${Date.now() - began} ms: ${job.kind} ${job.key}`)
  if (n % 500 === 0) console.log(`${n}/${jobs.length}`)
}
await browser.close()
server.close()
if (kept.size) console.log(`kept from the pack: ${rows.filter((r) => r.check).length} of ${rows.length}`)
console.log(`own shots instead of catalog previews: ${reshot}`)
if (bad.length) console.log('still bad ' + bad.length + ':\n  ' + bad.join('\n  '))
if (skipped.length) console.log('skipped ' + skipped.length + ':\n  ' + skipped.join('\n  '))

// ONLY=<регулярка кодов> вместе с KEEP — проба на нескольких вещах, пачка не меняется.
if (only && !DELTA) process.exit(0)
writeFileSync(join(work, 'rows.json'), JSON.stringify({ art, maxSide: MAX_SIDE, rows }))
const squeeze = (out, check) => {
  const packed = spawnSync('python3', [join(ROOT, 'scripts/item-art-pack.py'), work, out, check], { stdio: 'inherit' })
  if (packed.status !== 0) process.exit(packed.status ?? 1)
}
if (!DELTA) {
  mkdirSync(dirname(OUT), { recursive: true })
  squeeze(OUT, join(ROOT, 'scripts/item-art-check.json'))
  process.exit(0)
}
squeeze(join(work, 'delta.bin'), join(work, 'delta.json'))
const delta = readFileSync(join(work, 'delta.bin'))
const added = []
packReader((h) => h.rows.forEach(([key, , kind, of]) => added.push(of ? [key, kind, of] : [key, kind])), () => {}).push(new Uint8Array(delta))
if (!added.length) {
  console.log('DELTA: nothing new, the launchers have every picture')
  process.exit(0)
}
const file = createHash('sha1').update(delta).digest('hex').slice(0, 12) + '.bin'
const fresh = new Set(added.map(([key, kind, of]) => pictureId(kind, key, of)))
const before = live.packs.map((p) => ({ ...p, rows: p.rows.filter(([key, kind, of]) => !fresh.has(pictureId(kind, key, of))) })).filter((p) => p.rows.length && p.file !== file)
mkdirSync(DELTA, { recursive: true })
writeFileSync(join(DELTA, file), delta)
writeFileSync(join(DELTA, 'index.json'), JSON.stringify({ v: 1, packs: [...before, { file, rows: added }] }))
console.log(`DELTA: ${added.length} pictures, ${delta.length} B → cosmetics/previews/pack/${art}/${file}, then index.json`)
process.exit(0)
