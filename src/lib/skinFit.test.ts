import { describe, expect, test } from 'bun:test'
import { isSkinSheet, shrinkSkin, skinShape, type SkinPixelsData } from './skinFit'

type Paint = (x: number, y: number) => [number, number, number, number]
const sheet = (w: number, h: number, paint: Paint): SkinPixelsData => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(paint(x, y), (y * w + x) * 4)
  return { px, w, h }
}
/** Развёртка: голова, тело и ноги закрашены, пустые места листа — `rest`. */
const skin = (side: number, rest: [number, number, number, number] = [0, 0, 0, 0], h = side): SkinPixelsData => {
  const k = side / 64
  const used = (x: number, y: number) => (y < 8 ? (x >= 8 && x < 24) || (x >= 40 && x < 56) : y < 16 ? true : y < 20 ? (x >= 4 && x < 12) || (x >= 20 && x < 36) || (x >= 44 && x < 52) : y < 32 ? x < 56 : x >= 16 && x < 48)
  return sheet(side, h, (x, y) => (used(Math.floor(x / k), Math.floor(y / k)) ? [Math.floor(x / k) * 3, Math.floor(y / k) * 3, 90, 255] : rest))
}
const noise: Paint = (x, y) => [(x * 53 + y * 17) % 256, (x * 11 + y * 71) % 256, (x * y) % 256, 255]

describe('what counts as a skin file', () => {
  const cases: [string, SkinPixelsData, boolean][] = [
    ['HD skin 128×128', skin(128), true],
    ['HD skin 1024×1024', skin(1024), true],
    ['old 64×32 layout saved twice as big', skin(128, [0, 0, 0, 0], 64), true],
    ['skin whose empty places are filled with one colour', skin(256, [255, 255, 255, 255]), true],
    ['skin of a side that is not a multiple of 64', skin(500), true],
    ['photo', sheet(512, 512, noise), false],
    ['render of a character on a flat background', sheet(512, 512, (x, y) => (Math.abs(x - 256) < 180 && y > 10 ? noise(x, y) : [255, 255, 255, 255])), false],
  ]
  for (const [name, data, ok] of cases) test(name, () => expect(isSkinSheet(data)).toBe(ok))
})

describe('shape', () => {
  const cases: [number, number, boolean][] = [[64, 64, true], [64, 32, true], [128, 64, true], [500, 500, true], [64, 48, false], [1280, 720, false], [32, 32, false], [0, 0, false]]
  for (const [w, h, ok] of cases) test(`${w}×${h}`, () => expect(skinShape(w, h)).toBe(ok))
})

describe('shrinking', () => {
  test('a skin saved eight times bigger comes back pixel for pixel', () => {
    const small = shrinkSkin(skin(512))
    expect([small.w, small.h]).toEqual([64, 64])
    expect(Buffer.from(small.px).equals(Buffer.from(skin(64).px))).toBe(true)
  })
  test('the 2:1 layout stays 2:1', () => {
    const small = shrinkSkin(skin(128, [0, 0, 0, 0], 64))
    expect([small.w, small.h]).toEqual([64, 32])
  })
  test('no half-transparent pixels are left: the game would draw them as holes or as black', () => {
    const { px } = shrinkSkin(sheet(256, 256, (x, y) => [200, 10, 10, (x + y) % 3 ? 255 : 0]))
    for (let i = 3; i < px.length; i += 4) expect(px[i] === 0 || px[i] === 255).toBe(true)
  })
  test('transparent neighbours do not darken the colour', () => {
    const { px } = shrinkSkin(sheet(128, 128, (x, y) => (x % 2 && y % 2 ? [0, 0, 0, 0] : [240, 240, 240, 255])))
    expect([px[0], px[1], px[2], px[3]]).toEqual([240, 240, 240, 255])
  })
})
