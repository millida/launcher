// Pictures of the launcher for the site pages "for Windows, macOS and Linux": lobby, servers, builds and friends,
// each in Russian and English, taken from the show with demo data. Every nickname on them is made up (src/lib/demo.ts).
//
//   PLAYWRIGHT=<path to playwright-core> CHROME=<browser> node scripts/site-shots.mjs --url http://127.0.0.1:5198/ --out dir
//     [--screens lobby,servers,builds,friends] [--langs ru,en]
//
// The names are what the site expects: `lobby.webp` for Russian pages, `lobby-en.webp` for the rest.
// Run it on the day the version on the show is out to every player: the site must not show what people do not have.
// Exits with 1 and names the reason if a picture carries an e-mail, a broken or late image, or a placeholder.
// Two things it only prints, a person decides: Latin words that are not in the demo (a real server name is fine,
// a real nickname is not) and Russian words on an English screen. Only reads: everything but GET is cut off.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : process.argv[i + 1]
}
const URL0 = arg('url', 'http://127.0.0.1:5198/')
const OUT = resolve(arg('out', 'site-shots-out'))
/** The size the site gives these pictures; another one would stretch them. */
const SIZE = { width: 1400, height: 909 }
const OPEN = { lobby: {}, servers: { open: 'servers' }, builds: { open: 'builds', builds: 'site' }, friends: { open: 'friends' } }
const SCREENS = arg('screens', Object.keys(OPEN).join(',')).split(',')
const LANGS = arg('langs', 'ru,en').split(',')

const demo = readFileSync(new URL('../src/lib/demo.ts', import.meta.url), 'utf8')
const NICKS = [...new Set([...demo.matchAll(/(?:nickname|nick|DEMO_NICK) ?[:=] ?'([^']+)'/g)].map((m) => m[1]))]

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', '--hide-scrollbars', '--use-angle=metal', '--enable-gpu'] })
mkdirSync(OUT, { recursive: true })

/** Runs in the page: what is on the screen that must not reach the site. */
const inspect = ({ lang, nicks }) => {
  const seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  const inside = (e) => {
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
  }
  const all = [...document.querySelectorAll('body *')].filter((e) => inside(e) && seen(e))
  const words = all.flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()))
  const text = words.join('\n')
  const bad = []
  for (const m of text.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi) ?? []) bad.push('e-mail: ' + m)
  for (const e of all) {
    if (e.tagName === 'IMG' && e.complete && !e.naturalWidth) bad.push('broken image: ' + e.src.slice(0, 120))
    if (e.tagName === 'IMG' && !e.complete) bad.push('image still loading: ' + e.src.slice(0, 120))
    if (/skeleton|\bsk\b/.test(typeof e.className === 'string' ? e.className : '')) bad.push('placeholder: ' + e.className.slice(0, 80))
  }
  return { bad: [...new Set(bad)], russian: lang === 'en' ? [...new Set(words.filter((w) => /[а-яё]/i.test(w)))] : [], nicks: nicks.filter((n) => text.includes(n)), words }
}

let failed = 0
for (const lang of LANGS) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: lang === 'ru' ? 'ru-RU' : 'en-US' })
  await context.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()))
  for (const screen of SCREENS) {
    const page = await context.newPage()
    const q = new URLSearchParams({ preview: 'user', lang, ...OPEN[screen] })
    await page.goto(URL0 + '?' + q, { waitUntil: 'load' })
    await page.waitForFunction(() => !document.querySelector('#boot') || document.querySelector('#boot').classList.contains('gone'), null, { timeout: 20_000 }).catch(() => {})
    await page.waitForTimeout(6000)
    await page.addStyleTag({ content: '#demo-mark { display: none !important }' })
    await page.mouse.move(2, 2)
    const name = screen + (lang === 'ru' ? '' : '-' + lang) + '.webp'
    const cdp = await context.newCDPSession(page)
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 90 })
    writeFileSync(join(OUT, name), Buffer.from(data, 'base64'))
    const r = await page.evaluate(inspect, { lang, nicks: NICKS })
    if (process.argv.includes('--words')) console.log(r.words.join(' | '))
    if (!r.nicks.length && screen !== 'servers' && screen !== 'builds') r.bad.push('no demo nickname on the screen: is this the show with ?preview=user?')
    const foreign = lang === 'ru' ? [...new Set(r.words.filter((w) => /^(?=.*[A-Za-z])\w{3,16}$/.test(w) && !demo.includes(w)))] : []
    failed += r.bad.length
    console.log(`${name}: ${r.bad.length ? 'BAD ' + r.bad.join('; ') : 'ok'}; nicknames: ${r.nicks.join(', ') || 'none'}${foreign.length ? '; not from the demo: ' + foreign.join(' | ') : ''}${r.russian.length ? '; Russian words: ' + r.russian.join(' | ') : ''}`)
    await page.close()
  }
  await context.close()
}
await browser.close()
process.exit(failed ? 1 : 0)
