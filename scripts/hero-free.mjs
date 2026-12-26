// На герое не лежит ни одна кнопка, от шапки до подошв он виден целиком (владелец 25.12.2026).
// Меряет по точкам: снимает холст героя, отмечает его непрозрачные точки и считает, сколько их попало под чужие элементы.
//   PLAYWRIGHT=<путь к playwright-core> CHROME=<браузер> node scripts/hero-free.mjs <адрес показа> [папка снимков] [экран…]
import { mkdirSync } from 'node:fs'

const [base, shots = '', ...only] = process.argv.slice(2)
if (!base) {
  console.error('usage: node scripts/hero-free.mjs <http://127.0.0.1:5198> [folder] [screen…]')
  process.exit(2)
}
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
if (shots) mkdirSync(shots, { recursive: true })

const SIZES = (process.env.SIZES || '980x640,980x700,980x740,1100x700,1100x720,1180x790,1280x720,1366x768,1512x860,1920x1080,2560x1440').split(',').map((s) => s.split('x').map(Number))
/** Образы: обычный, самые широкие крылья с самой высокой шапкой, самая длинная шея с топором за спиной, пати. */
const LOOKS = {
  обычный: null,
  крупный: [['MILLIDA_GREAT_DRAGON_WINGS', 'WINGS'], ['MILLIDA_3RD_YEAR_HAT', 'HAT']],
  длинный: [['MILLIDA_GIRAFFE_HELMET', 'HEAD'], ['NEON_RGB_FLAME_BATTLE_AXE', 'BACK']],
  голый: [],
}
const SCREENS = [
  { name: 'лобби', q: '', looks: Object.keys(LOOKS), feet: true },
  { name: 'пати', q: '&party=1', looks: ['обычный'] },
  { name: 'новичок', q: '&newbie=1', looks: ['обычный'], close: true },
  { name: 'магазин', q: '&open=shop', looks: ['обычный', 'крупный'] },
  { name: 'скины', q: '&open=skins', looks: ['обычный'] },
  { name: 'друзья', q: '&open=friends', looks: ['обычный'] },
  { name: 'профиль', q: '&open=profile', looks: ['обычный'] },
].filter((s) => !only.length || only.includes(s.name))
/** Точек героя под чужим элементом, которых глаз не заметит: край сглаживания. */
const SPARE = 12

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--mute-audio', '--use-angle=metal', '--enable-gpu'] })
let bad = 0

/** Выполняется в окне: где герой и кто на нём лежит. */
const probe = () => {
  const seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  // Живая фигура — холст WebGL; у друзей и в профиле она картинкой. Мелкие картинки — это карточки.
  const heroes = [...document.querySelectorAll('canvas, .skin-body3d-slot > img')].filter((c) => (c.__gl || c.tagName === 'IMG') && seen(c) && c.getBoundingClientRect().width > 90 && c.getBoundingClientRect().height > 150 && !c.closest('button, .mr-skin, .vz-card'))
  const own = (h, e) => e.contains(h) || h.contains(e)
  const out = []
  for (const h of heroes) {
    const r = h.getBoundingClientRect()
    const k = 0.5
    const flat = document.createElement('canvas')
    flat.width = Math.round(r.width * k)
    flat.height = Math.round(r.height * k)
    const g = flat.getContext('2d', { willReadFrequently: true })
    g.drawImage(h, 0, 0, flat.width, flat.height)
    const px = g.getImageData(0, 0, flat.width, flat.height).data
    const at = (x, y) => px[(y * flat.width + x) * 4 + 3] > 200
    let left = 1e9, right = -1, top = 1e9, bottom = -1
    for (let y = 0; y < flat.height; y++) for (let x = 0; x < flat.width; x++) if (at(x, y)) (left = Math.min(left, x)), (right = Math.max(right, x)), (top = Math.min(top, y)), (bottom = Math.max(bottom, y))
    if (right < 0) continue
    const cut = [left <= 0 && 'слева', right >= flat.width - 1 && 'справа', top <= 0 && 'сверху', bottom >= flat.height - 1 && 'снизу'].filter(Boolean)
    const hits = []
    for (const e of document.querySelectorAll('button, a[href], input, [role=button], .lobby-row, .lrec-wrap, .pty, .lobby-notes > *, .tb-center, .lb-badge-wrap, .lb-acc, .fr-row, .req-row')) {
      // Прозрачная кнопка поверх друга — это он сам.
      if (own(h, e) || !seen(e) || e.matches('.party-hit')) continue
      const b = e.getBoundingClientRect()
      const x0 = Math.max(0, Math.ceil((b.left - r.left) * k)), x1 = Math.min(flat.width, Math.floor((b.right - r.left) * k))
      const y0 = Math.max(0, Math.ceil((b.top - r.top) * k)), y1 = Math.min(flat.height, Math.floor((b.bottom - r.top) * k))
      let n = 0
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(x, y)) n++
      if (n) hits.push([n, e.tagName.toLowerCase() + '.' + String(e.className?.baseVal ?? e.className).split(' ').slice(0, 3).join('.') + ' «' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24) + '»'])
    }
    const row = (document.querySelector('.dk-up') ?? document.querySelector('.lobby-row'))?.getBoundingClientRect()
    // Соседи не лежат и друг на друге: столбик слева и баннер справа — на полке, уведомление — на верхних кнопках.
    const rect = (s) => [...document.querySelectorAll(s)].filter(seen).map((e) => e.getBoundingClientRect())
    const over = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1
    const clash = [['.lobby-left .ht', '.lobby-row'], ['.lrec-wrap, .pty', '.lobby-row'], ['.lobby-notes > *', '.lrec-wrap'], ['#toast.show', '.topbar.is-lobby .lb-btn'], ['.lobby-notes > *', '.topbar.is-lobby .lb-btn']].filter(([a, b]) => rect(a).some((x) => rect(b).some((y) => over(x, y)))).map(([a, b]) => a + ' на ' + b)
    out.push({ clash, box: [left, top, right, bottom].map((v, i) => Math.round(v / k + (i % 2 ? r.top : r.left))), cut, hits: hits.sort((a, b) => b[0] - a[0]).slice(0, 4), feet: row ? Math.round(row.top - (r.top + (bottom + 1) / k)) : null })
  }
  return out
}

for (const screen of SCREENS)
  for (const look of screen.looks) {
    const page = await browser.newPage({ viewport: { width: SIZES[0][0], height: SIZES[0][1] }, locale: 'ru-RU' })
    await page.addInitScript((worn) => {
      if (worn) sessionStorage.setItem('m-demo-worn', JSON.stringify(worn))
      const was = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, o) {
        if (!/^webgl/.test(kind)) return was.call(this, kind, o)
        this.__gl = true
        return was.call(this, kind, { ...o, preserveDrawingBuffer: true })
      }
    }, LOOKS[look]?.map(([id, slot]) => ({ id, slot })) ?? null)
    await page.goto(`${base}/?preview=user${screen.q}`, { waitUntil: 'domcontentloaded', timeout: 120_000 })
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((c) => c.__gl && c.getBoundingClientRect().width > 120) || document.querySelector('.skin-body3d-slot > img'), null, { timeout: 120_000 }).catch(() => {})
    await page.waitForTimeout(+(process.env.WAIT || 9000))
    // Новичок закрыл первые шаги: в лобби остался их хотбар.
    if (screen.close) await page.click('button[aria-label="Закрыть"]')
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(2600)
      const worst = new Map()
      const feets = [], cut = new Set(), clash = new Set()
      let box = null
      for (let i = 0; i < 6; i++) {
        for (const h of await page.evaluate(probe)) {
          box ??= h.box
          if (screen.feet && h.feet !== null) feets.push(h.feet)
          h.clash.forEach((c) => clash.add(c))
          h.cut.forEach((c) => cut.add(c))
          for (const [n, name] of h.hits) worst.set(name, Math.max(n, worst.get(name) || 0))
        }
        await page.waitForTimeout(350)
      }
      const on = [...worst].filter(([, n]) => n > SPARE).sort((a, b) => b[1] - a[1])
      // Середина замеров: в танце герой подпрыгивает и вытягивает ногу.
      const feet = feets.length ? feets.sort((a, b) => a - b)[feets.length >> 1] : null
      const offFeet = screen.feet && look === 'голый' && (feet < 3 || feet > (height < 860 ? 14 : 48))
      const fail = !box || on.length || cut.size || offFeet || clash.size
      if (fail) bad++
      console.log(`${fail ? 'НЕТ' : 'да '} ${screen.name} · ${look} · ${width}×${height} · герой ${box ? box[2] - box[0] + '×' + (box[3] - box[1]) : 'не найден'}${feet === null ? '' : ' · до кнопок ' + feet}${cut.size ? ' · обрезан ' + [...cut].join(', ') : ''}${clash.size ? ' · наезжает: ' + [...clash].join(', ') : ''}${on.length ? ' · лежит: ' + on.map(([n, c]) => n + ' (' + c + ')').join(', ') : ''}`)
      if (shots) await page.screenshot({ path: `${shots}/${screen.name}-${look}-${width}x${height}.png` })
    }
    await page.close()
  }
await browser.close()
console.log(bad ? `не прошло: ${bad}` : 'герой свободен на всех размерах')
process.exit(bad ? 1 : 0)
