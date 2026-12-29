import { describe, expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import { CONTRAST_MIN, contrastOf, decodePng, inkContrast } from './ui-sweep-pixels.mjs'

const W = 12
const H = 8
const RECT = { x: 0, y: 0, w: W, h: H }
/** A picture of one colour with a 4×4 glyph of another in the middle. */
const pic = (ground, glyph) => {
  const px = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) px.set(glyph && x >= 4 && x < 8 && y >= 2 && y < 6 ? glyph : ground, (y * W + x) * 3)
  return { w: W, h: H, channels: 3, px }
}

describe('a label against what is behind it', () => {
  const cases = [
    ['white on dark is seen', [20, 20, 22], [255, 255, 255], true],
    ['the green plus on the green plate under the cursor (23.12.2026)', [94, 200, 77], [94, 200, 77], false],
    ['a shade apart still reads as gone', [94, 200, 77], [102, 208, 84], false],
    ['red on green of the same brightness is seen by its hue', [0, 128, 0], [200, 60, 0], true],
    ['quiet grey hint text is a style, not a loss', [30, 31, 34], [120, 121, 125], true],
  ]
  for (const [why, ground, glyph, seen] of cases) test(why, () => expect(inkContrast(pic(ground, glyph), pic(ground), RECT) >= CONTRAST_MIN).toBe(seen))
  test('an area outside the picture says nothing', () => expect(inkContrast(pic([0, 0, 0]), pic([0, 0, 0]), { x: 40, y: 0, w: 5, h: 5 })).toBeNull())
  test('contrast is the WCAG one', () => expect(Math.round(contrastOf([0, 0, 0], [255, 255, 255]))).toBe(21))
})

test('a screenshot is read whatever filter its lines use', () => {
  const chunk = (type, body) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(body.length)
    return Buffer.concat([len, Buffer.from(type, 'latin1'), body, Buffer.alloc(4)])
  }
  const head = Buffer.from([0, 0, 0, 2, 0, 0, 0, 5, 8, 2, 0, 0, 0])
  // Two pixels per line, the same (10,20,30) (40,50,60) written with filters 0–4.
  const raw = Buffer.from([
    0, 10, 20, 30, 40, 50, 60,
    1, 10, 20, 30, 30, 30, 30,
    2, 0, 0, 0, 0, 0, 0,
    3, 5, 10, 15, 15, 15, 15,
    4, 0, 0, 0, 0, 0, 0,
  ])
  const png = Buffer.concat([Buffer.alloc(8), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  const got = decodePng(png)
  expect([got.w, got.h]).toEqual([2, 5])
  for (let y = 0; y < 5; y++) expect([...got.px.slice(y * 6, y * 6 + 6)], `filter ${y}`).toEqual([10, 20, 30, 40, 50, 60])
})
