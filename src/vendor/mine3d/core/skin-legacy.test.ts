import { describe, expect, test as it } from 'bun:test'
import { classicArmsMissing, clearOverlayOfOpaqueSkin, convertLegacySkin, notchTransparencyHack } from './skin-legacy'

const W = 64

function blank(h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(W * h * 4)
}

function fill(d: Uint8ClampedArray, x: number, y: number, w: number, h: number, rgba: number[]) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) d.set(rgba, (j * W + i) * 4)
}

function px(d: Uint8ClampedArray, x: number, y: number): number[] {
  const i = (y * W + x) * 4
  return [...d.slice(i, i + 4)]
}

function alphaIn(d: Uint8ClampedArray, x: number, y: number, w: number, h: number): Set<number> {
  const out = new Set<number>()
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.add(d[(j * W + i) * 4 + 3])
  return out
}

/** Классический Стив 64×32: голова, тело, правые рука и нога; шапка пустая, углы пустые. */
function steve32(): Uint8ClampedArray {
  const d = blank(32)
  fill(d, 8, 0, 16, 8, [60, 40, 20, 255]) // голова сверху/снизу
  fill(d, 0, 8, 32, 8, [180, 120, 90, 255]) // голова по кругу
  fill(d, 4, 16, 8, 4, [50, 50, 180, 255]) // нога сверху/снизу
  fill(d, 20, 16, 16, 4, [0, 170, 170, 255]) // тело сверху/снизу
  fill(d, 44, 16, 8, 4, [180, 120, 90, 255]) // рука сверху/снизу
  fill(d, 0, 20, 56, 12, [0, 170, 170, 255]) // нога, тело, рука по кругу
  fill(d, 4, 20, 4, 12, [50, 50, 180, 255]) // нога спереди
  d.set([255, 0, 0, 255], (20 * W + 4) * 4) // метка: левый верх передней грани правой ноги
  return d
}

describe('convertLegacySkin (Minecraft processLegacySkin)', () => {
  it('64×32 Steve: second layer of body, sleeves and trousers stays fully transparent', () => {
    const out = convertLegacySkin(steve32(), W)
    expect(out.length).toBe(W * W * 4)
    expect(alphaIn(out, 0, 32, 56, 16)).toEqual(new Set([0])) // штанина, куртка, рукав справа
    expect(alphaIn(out, 0, 48, 16, 16)).toEqual(new Set([0])) // левая штанина
    expect(alphaIn(out, 48, 48, 16, 16)).toEqual(new Set([0])) // левый рукав
    expect(alphaIn(out, 32, 0, 32, 16)).toEqual(new Set([0])) // шапка
  })

  it('copies the right limbs to the left ones mirrored', () => {
    const out = convertLegacySkin(steve32(), W)
    expect(alphaIn(out, 16, 52, 16, 12)).toEqual(new Set([255])) // левая нога
    expect(alphaIn(out, 32, 52, 16, 12)).toEqual(new Set([255])) // левая рука
    // передняя грань ноги (4,20) → (20,52), зеркально: левый верх уходит в правый верх (23,52)
    expect(px(out, 23, 52)).toEqual([255, 0, 0, 255])
    expect(px(out, 20, 52)).toEqual([50, 50, 180, 255])
  })

  it('Notch hack: a hat with no see-through texel is cleared, the body under it is kept', () => {
    const d = steve32()
    fill(d, 32, 0, 32, 16, [0, 0, 0, 255]) // шапка залита чёрным
    fill(d, 56, 16, 8, 16, [0, 0, 0, 255]) // и неиспользуемые углы справа тоже
    fill(d, 36, 16, 8, 4, [0, 0, 0, 255])
    fill(d, 52, 16, 4, 4, [0, 0, 0, 255])
    const out = convertLegacySkin(d, W)
    expect(alphaIn(out, 32, 0, 32, 16)).toEqual(new Set([0]))
    expect(px(out, 40, 20)).toEqual([0, 170, 170, 255])
  })

  it('Notch hack keeps a hat that has any see-through texel', () => {
    const d = steve32()
    fill(d, 40, 8, 8, 8, [200, 200, 200, 255]) // шапка спереди
    expect(notchTransparencyHack(d, W)).toBe(false)
    expect(px(d, 41, 9)).toEqual([200, 200, 200, 255])
  })
})

describe('clearOverlayOfOpaqueSkin', () => {
  it('clears the second layer of a 64×64 skin without a single see-through texel', () => {
    const d = blank(64)
    fill(d, 0, 0, 64, 64, [0, 0, 0, 255])
    expect(clearOverlayOfOpaqueSkin(d, W)).toBe(true)
    expect(alphaIn(d, 16, 32, 24, 16)).toEqual(new Set([0]))
    expect(alphaIn(d, 16, 16, 24, 16)).toEqual(new Set([255]))
  })
})

describe('classicArmsMissing', () => {
  it('a skin drawn for slim arms has nothing on the faces only wide arms have', () => {
    const slim = blank(64)
    fill(slim, 40, 20, 14, 12, [180, 120, 90, 255]) // правая рука 3 px: 4+3+4+3
    fill(slim, 44, 16, 6, 4, [180, 120, 90, 255])
    fill(slim, 32, 52, 14, 12, [180, 120, 90, 255])
    fill(slim, 36, 48, 6, 4, [180, 120, 90, 255])
    expect(classicArmsMissing(slim, W, W)).toBe(true)
  })

  it('a wide-arm skin keeps its arms', () => {
    const wide = convertLegacySkin(steve32(), W)
    expect(classicArmsMissing(wide, W, W)).toBe(false)
  })
})
