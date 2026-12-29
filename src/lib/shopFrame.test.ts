import { expect, test } from 'bun:test'
import { SHOP_FEET, SHOP_FILL, SHOP_FIT, SHOP_LEAST, shopDrop, shopFill } from './shopFrame'

test('ноги стоят на своей линии, голова не упирается в верх сцены', () => {
  expect((1 - (SHOP_FIT.offsetY - SHOP_FIT.fillY)) / 2).toBeCloseTo(SHOP_FEET, 6)
  expect(SHOP_FEET - SHOP_FILL).toBeGreaterThan(0.05)
})

test('вещь выше сцены опускает фигуру ровно на нехватку и 8 px, остальные вещи её не двигают', () => {
  expect(shopDrop(0.88, 446)).toBe(0)
  expect(shopDrop(1.02, 446)).toBe(Math.round(0.01 * 446 + 8))
  expect(shopDrop(9, 446)).toBe(Math.round(446 * 0.05))
})

test('рост по телу: обычная вещь героя не уменьшает, широкая — только пока не войдёт и не ниже 70 %', () => {
  const box = (w: number, up: number) => ({ minX: -w, maxX: w, maxY: 1 - 2 * SHOP_FEET + 2 * SHOP_FILL * up })
  expect(shopFill(box(0.6, 1), SHOP_FILL)).toBe(SHOP_FILL)
  const cap = shopFill(box(0.6, 1.2), SHOP_FILL)
  expect(cap).toBeLessThan(SHOP_FILL)
  expect(cap).toBeGreaterThan(SHOP_LEAST)
  expect(shopFill(box(3, 2), SHOP_FILL)).toBe(SHOP_LEAST)
  expect(shopFill(box(3, 2), 0.45, 0.45), 'экран PLUS держит свой рост').toBe(0.45)
})
