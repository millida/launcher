import { expect, test } from 'bun:test'
import { PORTRAIT_FEET, portraitFill } from './shopFrame'

const feet = 1 - 2 * PORTRAIT_FEET
/** Образ при росте `fill`: ширина и высота в ростах фигуры. */
const box = (fill: number, wide: number, tall: number) => ({ minX: -fill * wide, maxX: fill * wide * 0.8, maxY: feet + 2 * fill * tall })

test('фигура без вещей стоит во весь рост, крылья и шляпа целиком в кадре', () => {
  expect(portraitFill(box(0.5, 0.45, 1), 0.5)).toBe(0.84)
  for (const [wide, tall] of [[1.9, 1], [0.5, 1.4], [2.4, 1.6]] as const) {
    const fill = portraitFill(box(0.5, wide, tall), 0.5)
    const got = box(fill, wide, tall)
    expect(Math.max(-got.minX, got.maxX)).toBeLessThanOrEqual(1)
    expect(got.maxY).toBeLessThanOrEqual(1)
    expect(fill).toBeGreaterThan(0.2)
  }
})
