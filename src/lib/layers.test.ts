import { describe, expect, test } from 'bun:test'
import { nearest, type Box } from './layers'

const b = (x: number, y: number, w = 100, h = 40): Box => ({ x, y, w, h })

describe('стрелки в окнах и меню', () => {
  test('меню: вниз и вверх — соседняя строка, за край не прыгает', () => {
    const rows = [b(0, 0), b(0, 40), b(0, 80)]
    expect(nearest(rows[0]!, rows, 'down')).toBe(1)
    expect(nearest(rows[2]!, rows, 'up')).toBe(1)
    expect(nearest(rows[2]!, rows, 'down')).toBe(-1)
  })
  test('кнопки вопроса стоят в ряд: вправо — следующая, а не та, что ниже', () => {
    const list = [b(0, 100), b(110, 100), b(90, 150)]
    expect(nearest(list[0]!, list, 'right')).toBe(1)
  })
  test('вниз с крестика в углу — в содержимое окна', () => {
    const list = [b(400, 0, 38, 38), b(20, 60, 300, 40), b(300, 120)]
    expect(nearest(list[0]!, list, 'down')).toBeGreaterThan(0)
  })
})
