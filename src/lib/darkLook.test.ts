import { describe, expect, test } from 'bun:test'
import { PICTURE, brightness, darkPixels, liftOf, measureDark } from './darkLook'
import { cardColor, finishPicture, measurePicture, pictureFaults } from './pictureCheck'

const SIDE = 160
/** Вещь 80×100 посреди кадра: рисунок клеткой из двух цветов. */
function picture(a: number[], b: number[], box = { x: 40, y: 30, w: 80, h: 100 }): Uint8ClampedArray {
  const px = new Uint8ClampedArray(SIDE * SIDE * 4)
  for (let y = box.y; y < box.y + box.h; y += 1)
    for (let x = box.x; x < box.x + box.w; x += 1) px.set([...((x >> 3) + (y >> 3)) % 2 ? a : b, 255], (y * SIDE + x) * 4)
  return px
}
const at = (px: Uint8ClampedArray, x: number, y: number) => brightness(...([0, 1, 2].map((c) => px[(y * SIDE + x) * 4 + c]) as [number, number, number]))
const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']

describe('тёмные вещи', () => {
  test('чёрная вещь видна на карточке каждой редкости, рисунок остаётся', () => {
    for (const rarity of RARITIES) {
      const raw = picture([12, 11, 14], [30, 28, 34])
      expect(pictureFaults(measurePicture(raw, SIDE, SIDE, cardColor(rarity)))).toContain('тёмная')
      expect([rarity, pictureFaults(finishPicture(raw, SIDE, SIDE, rarity))]).toEqual([rarity, []])
      expect(at(raw, 82, 80) - at(raw, 90, 80)).not.toBe(0)
    }
  })

  test('светлая вещь не меняется ни на точку', () => {
    const px = picture([200, 180, 90], [120, 110, 60])
    const was = px.slice()
    expect(darkPixels(px, SIDE, SIDE)).toBe(false)
    expect(px).toEqual(was)
  })

  test('светлая деталь чёрной вещи остаётся собой, порядок яркостей сохраняется', () => {
    const look = measureDark(picture([12, 11, 14], [40, 38, 44]), PICTURE)!
    expect(liftOf(0.6, look)).toBeCloseTo(0.6, 5)
    let last = 0
    for (let b = 0; b <= 1; b += 0.01) {
      const v = liftOf(b, look)
      expect(v).toBeGreaterThanOrEqual(last)
      last = v
    }
  })

  test('вещь цвета своей карточки получает кромку', () => {
    const [r, g, b] = cardColor('RARE')
    const px = picture([r + 8, g + 8, b + 8], [r + 20, g + 20, b + 20])
    expect(pictureFaults(measurePicture(px, SIDE, SIDE, [r, g, b]))).toContain('сливается с фоном')
    expect(pictureFaults(finishPicture(px, SIDE, SIDE, 'RARE'))).toEqual([])
  })

  test('пустую, обрезанную и мелкую картинку проверка не пропускает', () => {
    const faults = (px: Uint8ClampedArray) => pictureFaults(measurePicture(px, SIDE, SIDE, cardColor('COMMON')))
    expect(faults(new Uint8ClampedArray(SIDE * SIDE * 4))).toEqual(['пустая'])
    expect(faults(picture([200, 60, 60], [90, 200, 90], { x: 0, y: 30, w: 100, h: 100 }))).toEqual(['обрезана краем'])
    expect(faults(picture([200, 60, 60], [90, 200, 90], { x: 60, y: 60, w: 40, h: 40 }))).toEqual(['мелкая'])
  })
})
