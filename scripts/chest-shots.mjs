// Снимки 3D-сундуков в PNG (06.10.2026): то же 3D, что в ChestLive, для мест,
// где живой WebGL-холст не нужен или недоступен (клетки пропуска, плитки, лёгкая
// графика). Модели — свои (components/daily/chests/*.bbmodel).
// Запуск на сборке показа (scripts/chest-demo-build.mjs, любой статический сервер):
//   node scripts/chest-shots.mjs <адрес demo.html> [playwright] [уровни или темы через запятую]
// Пишет public/chests/<theme>.png и <tier>[-<tint>].png, 256×256, прозрачный фон. Модель поменялась —
// переснять её снимок: сундук в магазине и на сцене открытия обязан быть один.
import { writeFileSync, mkdirSync } from 'node:fs'
const url = process.argv[2] || 'http://127.0.0.1:5173/src/components/chest/fx/demo.html?preview'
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
await page.goto(url)
await page.waitForFunction(() => !!window.__chestShot)
mkdirSync('public/chests', { recursive: true })
for (const [tier, tint, theme] of SHOTS) {
  if (only && !only.includes(theme ?? tier + (tint ?? ''))) continue
  const png = await page.evaluate(([t, c, k]) => window.__chestShot(t, c ?? undefined, k), [tier, tint, theme])
  const name = theme ?? tier.toLowerCase() + (tint ? '-' + tint.replace('#', '') : '')
  writeFileSync('public/chests/' + name + '.png', Buffer.from(png.split(',')[1], 'base64'))
  console.log(name)
}
await browser.close()
