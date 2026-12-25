import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { bodyBox, dockFeetAt, dockZoom, FEET_GAP, HERO_GAP, HERO_MIN, heroScale, type Box } from './heroRoom'
import { lobbyFigureBox } from './lobbyFrame'

const css = (file: string) => readFileSync(new URL('../stage/' + file, import.meta.url), 'utf8')

describe('место героя в лобби', () => {
  // Высота полки в расчёте записана числом: стили сменились, а число нет — подошвы уйдут под кнопки.
  test('полка в расчёте та же, что в стилях', () => {
    const dock = css('lobby-dock.css')
    const num = (re: RegExp) => Number(re.exec(dock)?.[1])
    const pads = /\.lobby-row \{[^}]*padding: (\d+)px \d+px (\d+)px/.exec(dock)!
    const plate = (from: string) => Number(new RegExp('\\.dk-build \\{[^}]*height: (\\d+)px').exec(from)?.[1])
    const row = num(/\.dk-t \{[^}]*height: (\d+)px/)
    const scene = 700
    const stands = scene - dockFeetAt(scene, 1300) * scene - FEET_GAP
    expect(stands).toBeCloseTo(Number(pads[1]) + Number(pads[2]) + plate(dock) + num(/\.dk-up \{[^}]*margin-bottom: (\d+)px/) + row)
    const narrow = dock.slice(dock.indexOf('@media (max-width: 1160px)'))
    expect(stands).toBeCloseTo(Number(pads[1]) + Number(pads[2]) + plate(narrow) + Number(/margin-bottom: (\d+)px/.exec(narrow)?.[1]) + row)
    for (const [, at, zoom] of dock.matchAll(/@media \(min-width: (\d+)px\) \{ [^{]*\.lobby-side \{ zoom: ([\d.]+); \} \}/g)) expect(dockZoom(Number(at))).toBe(Number(zoom))
  })

  test('подошвы над кнопками на любом размере окна, рост не меньше 0,44 сцены', () => {
    for (const [w, h] of [[980, 656], [1100, 676], [1280, 676], [1366, 724], [1512, 901], [1920, 1036], [2560, 1396]] as const) {
      const { feet, tall } = lobbyFigureBox(h, 0, h, dockFeetAt(h, w), 1)
      expect(h - 190 * dockZoom(w) - feet, w + '×' + h).toBeGreaterThanOrEqual(FEET_GAP - 0.01)
      expect(tall / h, w + '×' + h).toBeGreaterThan(0.44)
      expect(feet - tall, w + '×' + h).toBeGreaterThan(80)
    }
  })

  const foot = { x: 500, y: 600 }
  const wings: Box = { left: 200, right: 800, top: 250, bottom: 420 }
  const body = bodyBox(foot, 400)

  test('соседи далеко — рост обычный, ни одного соседа — тоже', () => {
    expect(heroScale([body, wings], foot, [])).toBe(1)
    expect(heroScale([body, wings], foot, [{ left: 900, right: 1200, top: 100, bottom: 500 }])).toBeCloseTo(1)
  })

  test('крылья шире места — герой меньше ровно настолько, чтобы не задеть баннер', () => {
    const banner = { left: 700, right: 1000, top: 200, bottom: 460 }
    const k = heroScale([body, wings], foot, [banner])
    expect(k).toBeLessThan(1)
    expect(500 + 300 * k).toBeLessThanOrEqual(banner.left - HERO_GAP + 0.01)
    expect(500 + 300 * (k + 0.03)).toBeGreaterThan(banner.left - HERO_GAP)
  })

  test('под крыльями пусто: низкий сосед сбоку героя не уменьшает', () => {
    expect(heroScale([body, wings], foot, [{ left: 700, right: 1000, top: 500, bottom: 640 }])).toBeCloseTo(1)
  })

  test('шапка упирается в верхние кнопки, но мельче предела герой не становится', () => {
    const hat: Box = { left: 450, right: 550, top: 20, bottom: 210 }
    const k = heroScale([body, hat], foot, [{ left: 520, right: 980, top: 0, bottom: 80 }])
    expect(600 - 580 * k).toBeGreaterThanOrEqual(80 + HERO_GAP - 0.01)
    expect(heroScale([body], foot, [{ left: 0, right: 1000, top: 0, bottom: 1000 }])).toBe(HERO_MIN)
  })
})
