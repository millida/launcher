import { expect, test } from 'bun:test'
import { SHOP_FEET, SHOP_FILL, SHOP_FIT, shopDrop } from './shopFrame'

test('ноги стоят на своей линии, голова не упирается в верх сцены', () => {
  expect((1 - (SHOP_FIT.offsetY - SHOP_FIT.fillY)) / 2).toBeCloseTo(SHOP_FEET, 6)
  expect(SHOP_FEET - SHOP_FILL).toBeGreaterThan(0.15)
})

test('вещь выше сцены опускает фигуру ровно на нехватку и 8 px, остальные вещи её не двигают', () => {
  expect(shopDrop(0.88, 446)).toBe(0)
  expect(shopDrop(1.59, 446)).toBe(Math.round(0.295 * 446 + 8))
  expect(shopDrop(9, 446)).toBe(Math.round(446 * 0.45))
})
