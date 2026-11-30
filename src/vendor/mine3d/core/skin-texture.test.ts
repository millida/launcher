import { describe, expect, test as it } from 'bun:test'
import { bleedTransparentRGB } from './skin-texture'

describe('bleedTransparentRGB', () => {
  it('gives a see-through texel next to a solid one the neighbour colour and keeps far ones', () => {
    // 4x1: solid red, empty, empty, empty
    const src = new Uint8ClampedArray([200, 10, 10, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const out = new Uint8ClampedArray(src)
    bleedTransparentRGB(src, out, 4, 1)
    expect([...out.slice(4, 8)]).toEqual([200, 10, 10, 255])
    expect([...out.slice(8, 12)]).toEqual([0, 0, 0, 0])
    expect([...out.slice(0, 4)]).toEqual([200, 10, 10, 255])
  })
})
