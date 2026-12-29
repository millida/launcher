import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dockFeetAt, dockZoom, FEET_GAP } from './heroRoom'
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

  // Владелец 25.12.2026: тело — около 60 % высоты от верха окна до кнопок над полкой, у всех одинаково. Окно выше сцены на строку заголовка.
  test('тело занимает около 60 % места над кнопками', () => {
    for (const [w, h] of [[1024, 596], [1093, 570], [1122, 591], [1280, 676], [1400, 746], [1920, 1036]] as const) {
      const { tall } = lobbyFigureBox(h, 0, h, dockFeetAt(h, w), 1)
      const room = 44 + h - 190 * dockZoom(w)
      expect(tall / room, w + '×' + h).toBeGreaterThan(0.55)
      expect(tall / room, w + '×' + h).toBeLessThan(0.66)
    }
  })
})
