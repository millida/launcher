import { expect, test } from 'bun:test'
import { inkBox } from './snugArt'

const picture = (rows: string[]) => {
  const a = new Uint8ClampedArray(rows.length * rows.length * 4)
  rows.forEach((row, y) => [...row].forEach((c, x) => (a[(y * rows.length + x) * 4 + 3] = c === '#' ? 255 : c === '.' ? 8 : 0)))
  return a
}

test('the drawing is found inside its transparent margins, faint edges do not count', () => {
  expect(inkBox(picture(['    ', ' .##', '  ##', '    ']), 4)).toEqual({ x: 0.5, y: 0.25, w: 0.5, h: 0.5 })
  expect(inkBox(picture(['  ', '  ']), 2)).toBeNull()
})
