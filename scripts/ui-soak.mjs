// Hours of standing open in a couple of minutes: a fast clock, a person who leaves, comes back and leaves again.
// Reports what only grows: pending timers, window listeners, parked frames, memory. 24.12.2026: a mascot nobody
// saw armed 25 timers a second after the window woke, and the launcher died with 3 GB an hour later.
//
//   PLAYWRIGHT=… CHROME=… node scripts/ui-soak.mjs --url http://127.0.0.1:5199/ [--screens play,rubies] [--rounds 4]
const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : process.argv[i + 1]
}
const URL0 = arg('url', 'http://127.0.0.1:5199/')
const SCREENS = arg('screens', 'play,playhub,builds,mods,rubies,skins,plus,friends,chat,top,hosting,servers,settings').split(',')
const ROUNDS = Number(arg('rounds', '3'))
const LIMIT_MS = 100_000

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', '--disable-3d-apis', '--js-flags=--expose-gc'] })

function count() {
  let hidden = false
  Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true })
  Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible'), configurable: true })
  const from = () => (new Error().stack || '').split('\n').slice(3, 6).map((l) => l.replace(/^\s*at /, '').replace(/https?:\/\/[^/]+\/(assets|src)\//g, '').replace(/\?[^:)]*/g, '')).join(' < ')
  const live = new Map()
  const wrap = (kind, set, clear, once) => {
    const s = window[set]
    const c = window[clear]
    window[set] = (f, ms, ...a) => {
      const id = s((...x) => {
        if (once) live.delete(kind + id)
        return typeof f === 'function' ? f(...x) : undefined
      }, ms, ...a)
      live.set(kind + id, from())
      return id
    }
    window[clear] = (id) => {
      live.delete(kind + id)
      c(id)
    }
  }
  wrap('t', 'setTimeout', 'clearTimeout', true)
  wrap('i', 'setInterval', 'clearInterval', false)
  let heard = 0
  for (const o of [window, document]) {
    const add = o.addEventListener.bind(o)
    const del = o.removeEventListener.bind(o)
    o.addEventListener = (...a) => (heard++, add(...a))
    o.removeEventListener = (...a) => (heard--, del(...a))
  }
  window.__soak = {
    hide(v) {
      hidden = v
      document.dispatchEvent(new Event('visibilitychange'))
    },
    touch: () => window.dispatchEvent(new Event('pointermove')),
    read() {
      const by = {}
      for (const w of live.values()) by[w] = (by[w] || 0) + 1
      return { timers: live.size, heard, by: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3) }
    },
  }
}

let bad = 0
for (const screen of SCREENS) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU' })
  await page.clock.install()
  await page.addInitScript(count)
  await page.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()))
  const cdp = await page.context().newCDPSession(page)
  const read = async () => {
    await page.evaluate(() => window.gc?.())
    return { ...(await page.evaluate(() => window.__soak.read())), mb: Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6) }
  }
  const t0 = Date.now()
  const log = []
  let mins = 0
  const run = (async () => {
    await page.goto(URL0 + '?preview=user' + (screen === 'play' ? '' : '&open=' + screen), { waitUntil: 'load' })
    await page.waitForTimeout(7000)
    await page.clock.runFor(60_000)
    log.push(await read())
    for (let i = 0; i < ROUNDS; i++) {
      for (let m = 0; m < 9; m++) {
        await page.clock.runFor(60_000)
        mins++
      }
      await page.evaluate(() => window.__soak.touch())
      await page.clock.runFor(60_000)
      await page.evaluate(() => window.__soak.hide(true))
      await page.clock.runFor(5 * 60_000)
      await page.evaluate(() => (window.__soak.hide(false), window.__soak.touch()))
      await page.clock.runFor(60_000)
      log.push(await read())
    }
  })()
  let stuck = ''
  await Promise.race([run, new Promise((r) => setTimeout(() => r((stuck = `окно встало, прошло ${mins} мин`)), LIMIT_MS))]).catch((e) => (stuck = String(e).slice(0, 120)))
  run.catch(() => {})
  const a = log[0]
  const z = log.at(-1)
  const grows = stuck || (a && z && (z.timers > a.timers + 20 || z.heard > a.heard + 20 || z.mb > a.mb * 1.6 + 20))
  if (grows) bad++
  console.log(`${grows ? 'РАСТЁТ' : 'чисто '} ${screen}: таймеры ${log.map((l) => l.timers).join('→')}, слушатели ${log.map((l) => l.heard).join('→')}, память ${log.map((l) => l.mb).join('→')} МБ${stuck ? ' · ' + stuck : ''} (${Math.round((Date.now() - t0) / 1000)} с)`)
  if (grows && z) for (const [w, n] of z.by) console.log(`    ${n} × ${w}`)
  await page.close().catch(() => {})
}
await browser.close()
process.exit(bad ? 1 : 0)
