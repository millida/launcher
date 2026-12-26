// Acceptance walk over a built launcher: every screen, tab and window in every width, language and state,
// one picture each, plus the defects a machine can name. Companion of ui-sweep.mjs (contrast and hover);
// this one is wide and quick, that one is deep.
//
//   PLAYWRIGHT=… CHROME=… node scripts/ui-accept.mjs --url http://127.0.0.1:5199/ --out dir
//     [--sizes 980x640,1280x800,1440x900] [--langs ru-RU,en-US] [--states user,guest,empty,offline,long]
//     [--screens play,playhub] [--press]
// --press presses one button of every look: what opens is photographed, what answers nothing is reported.
// Everything but GET is cut off, so nothing is bought, sent or deleted. Muted, one tab.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { collectPage, installSweep } from './lib/ui-sweep-page.mjs'
import { collectAccept, watchPress } from './lib/ui-accept-page.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : process.argv[i + 1]
}
const URL0 = arg('url', 'http://127.0.0.1:5199/')
const OUT = resolve(arg('out', 'ui-accept-out'))
const SHOTS = join(OUT, 'снимки')
const SIZES = arg('sizes', '980x640,1280x800,1440x900').split(',').map((s) => s.split('x').map(Number))
const LANGS = arg('langs', 'ru-RU,en-US').split(',')
const STATES = arg('states', 'user').split(',')
const SCREENS = arg('screens', 'play,playhub,builds,mods,rubies,skins,plus,premium,friends,chat,top,hosting,servers,settings').split(',')
const PRESS = process.argv.includes('--press')
const NAME = arg('name', PRESS ? 'нажатия' : 'обход')
const LONG = 'Александр_Константинопольский_2026'

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', '--hide-scrollbars', '--disable-3d-apis'] })
mkdirSync(SHOTS, { recursive: true })
const rows = []
const seen = new Map()
const save = () => writeFileSync(join(OUT, NAME + '.json'), JSON.stringify(rows, null, 1))

function add(where, f, shot) {
  // One defect of one element is one row, whatever widths and languages it shows in.
  const key = [f.kind, f.sel, f.kind === 'text' || f.kind === 'untranslated' ? f.text : ''].join('|')
  const at = `${where.size[0]} ${where.lang.slice(0, 2)} ${where.state}`
  const old = seen.get(key)
  if (old) {
    if (!old.at.includes(at)) old.at.push(at)
    if (!old.screens.includes(where.screen)) old.screens.push(where.screen)
    return
  }
  const row = { kind: f.kind, screens: [where.screen], at: [at], text: f.text, detail: f.detail, sel: f.sel, other: f.other, rect: f.rect, shot }
  seen.set(key, row)
  rows.push(row)
}

const file = (where) => [where.screen.replace(/[^\p{L}\d]+/gu, '-').slice(0, 70), where.size[0], where.lang.slice(0, 2), where.state].join('_') + '.jpg'

async function look(page, where) {
  const shot = file(where)
  await page.mouse.move(2, 2)
  await page.screenshot({ path: join(SHOTS, shot), type: 'jpeg', quality: 72 })
  for (const f of await page.evaluate(collectPage, null)) add(where, f, shot)
  for (const f of await page.evaluate(collectAccept, where.lang.slice(0, 2))) add(where, f, shot)
}

async function open(page, screen, state) {
  const q = new URLSearchParams(state === 'guest' ? { preview: '' } : { preview: 'user' })
  if (state === 'empty') q.set('empty', screen === 'play' || screen === 'playhub' ? 'builds' : screen)
  if (screen !== 'play') q.set('open', screen)
  await page.goto(URL0 + '?' + q, { waitUntil: 'load' })
  await page.waitForFunction(() => !document.querySelector('#boot') || document.querySelector('#boot').classList.contains('gone'), null, { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(3500)
  await page.waitForFunction(() => !document.querySelector('.welcome-body'), null, { timeout: 12_000 }).catch(() => {})
}

/** The screen, its tabs, and the tabs a tab brings with it. */
async function walk(page, where) {
  await look(page, where)
  const done = new Set()
  const level = async (path, depth) => {
    for (const tab of await page.evaluate(() => window.__sweep.tabs())) {
      if (done.has(tab.text)) continue
      done.add(tab.text)
      if (!(await page.evaluate((t) => window.__sweep.openTab(t), tab))) continue
      await page.waitForTimeout(1500)
      await look(page, { ...where, screen: path + '/' + tab.text })
      if (depth < 2) await level(path + '/' + tab.text, depth + 1)
    }
  }
  await level(where.screen, 1)
}

async function press(page, where) {
  const openers = await page.evaluate(() => window.__sweep.openers())
  const resting = (await page.evaluate(() => window.__sweep.layer()))?.sig
  const layers = new Set()
  for (const o of openers) {
    await page.evaluate(watchPress)
    let asked = 0
    const count = () => asked++
    page.on('request', count)
    const hit = await page.evaluate((l) => window.__sweep.press(l), o.look).catch(() => false)
    if (!hit) {
      page.off('request', count)
      continue
    }
    await page.waitForTimeout(1000)
    page.off('request', count)
    const layer = await page.evaluate(() => window.__sweep.layer()).catch(() => null)
    const changes = await page.evaluate(() => window.__pressed?.() ?? 1).catch(() => 1)
    if (!changes && !asked) add(where, { kind: 'dead', sel: o.look.slice(0, 120), text: o.text, detail: 'нажатие ничего не меняет' }, file(where))
    const key = layer && layer.sig + '|' + layer.title
    if (layer && layer.sig !== resting && !layers.has(key)) {
      layers.add(key)
      await page.waitForTimeout(700)
      await look(page, { ...where, screen: `${where.screen}→${o.text.slice(0, 22)}→${layer.title.slice(0, 26)}` })
    }
    await open(page, where.screen, where.state)
  }
}

for (const lang of LANGS) {
  for (const size of SIZES) {
    for (const state of STATES) {
      const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: lang })
      await context.addInitScript(installSweep)
      if (state === 'long') {
        await context.addInitScript((nick) => localStorage.setItem('m-accounts', JSON.stringify([{ id: 'p1', nick, kind: 'millida' }])), LONG)
        await context.addInitScript(() => localStorage.setItem('m-active', 'p1'))
      }
      await context.route('**/*', (r) => (r.request().method() === 'GET' && !(state === 'offline' && /\/papi\//.test(r.request().url())) ? r.continue() : r.abort()))
      for (const screen of SCREENS) {
        const page = await context.newPage()
        page.setDefaultTimeout(15_000)
        const where = { screen, size, lang, state }
        page.on('pageerror', (e) => add(where, { kind: 'error', sel: 'страница', text: e.message.slice(0, 160), detail: 'ошибка страницы' }, file(where)))
        page.on('response', (r) => r.status() >= 400 && r.request().resourceType() === 'image' && add(where, { kind: 'image', sel: r.url().slice(0, 140), text: 'картинка не загрузилась', detail: 'HTTP ' + r.status() }, file(where)))
        const t0 = Date.now()
        try {
          await open(page, screen, state)
          await (PRESS ? press(page, where) : walk(page, where))
        } catch (e) {
          add(where, { kind: 'error', sel: 'обход', text: String(e).slice(0, 160), detail: 'обход прервался' }, '')
        }
        console.log(`${lang.slice(0, 2)} ${size[0]} ${state} ${screen}: всего ${rows.length}, ${Math.round((Date.now() - t0) / 1000)} с`)
        save()
        await page.close().catch(() => {})
      }
      await context.close()
    }
  }
}
await browser.close()
