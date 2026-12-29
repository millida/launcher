// Снимки 3D-сундуков в PNG (06.10.2026): то же 3D, что в ChestLive, для мест,
// где живой WebGL-холст не нужен или недоступен (клетки пропуска, плитки, лёгкая
// графика). Модели — свои (components/daily/chests/*.bbmodel).
// Запуск: npx vite, затем
//   node scripts/chest-shots.mjs [адрес vite] [playwright] [уровни или темы через запятую]
// Страницы у снимка нет: пустой адрес отдаёт сам скрипт, сцену грузит прямо из исходников.
// Пишет public/chests/<theme>.png и <tier>[-<tint>].png, 256×256, прозрачный фон. Модель поменялась —
// переснять её снимок: сундук в магазине и на сцене открытия обязан быть один.
import { writeFileSync, mkdirSync } from 'node:fs'
const url = new URL('/shot.html', process.argv[2] || 'http://127.0.0.1:5173').href
const pw = process.argv[3] || process.env.PLAYWRIGHT || 'playwright'
const only = process.argv[4]?.split(',')
const { chromium } = await import(pw)
export const SHOTS = [
  ['COMMON'], ['RARE'], ['EPIC'], ['LEGEND'],
  ['RARE', '#ff6a1a'], ['COMMON', '#e9eeff'], ['COMMON', '#3d6aff'], ['EPIC', '#3de0c8'], ['RARE', '#ffc93d'], ['EPIC', '#ff5fa8'], ['RARE', '#ff2d55'],
  ...['flame', 'dark', 'mythic', 'future', 'wings', 'pets', 'emotes', 'starter', 'capes', 'hats', 'effects', 'shards', 'newyear', 'cozy', 'banners'].map((theme) => ['LEGEND', undefined, theme]),
]
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ deviceScaleFactor: 1 })
await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }))
await page.goto(url)
await page.evaluate(() => {
  window.__chestShot = async (tier, tint, theme) => {
    const { createChestScene } = await import('/src/components/daily/chestScene.ts')
    const c = document.createElement('canvas')
    c.width = c.height = 256
    c.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px'
    document.body.append(c)
    const s = createChestScene(c, { tier, tint, theme, mode: 'closed', reduced: true, look: 'model', framing: 'hero', preserve: true })
    if (!s) throw new Error('no WebGL')
    s.resize(256, 256)
    await new Promise((ok) => setTimeout(ok, 1500))
    const url = c.toDataURL('image/png')
    s.dispose()
    c.remove()
    return url
  }
})
mkdirSync('public/chests', { recursive: true })
for (const [tier, tint, theme] of SHOTS) {
  if (only && !only.includes(theme ?? tier + (tint ?? ''))) continue
  const png = await page.evaluate(([t, c, k]) => window.__chestShot(t, c ?? undefined, k), [tier, tint, theme])
  const name = theme ?? tier.toLowerCase() + (tint ? '-' + tint.replace('#', '') : '')
  writeFileSync('public/chests/' + name + '.png', Buffer.from(png.split(',')[1], 'base64'))
  console.log(name)
}
await browser.close()
