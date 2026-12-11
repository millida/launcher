import { describe, expect, it } from 'bun:test'
import { fit, VOL_OF, volFor } from './px3d'

describe('объёмные значки', () => {
  it('у каждого значка из списка есть рисунок', () => {
    for (const id of Object.keys(VOL_OF)) expect(volFor(id)).not.toBeNull()
  })

  it('клетка всегда целая и не меньше 1', () => {
    expect(fit({ w: 13, h: 13 }, 18, 18)).toEqual({ cell: 1, ox: 2, oy: 2 })
    expect(fit({ w: 13, h: 13 }, 28, 28)).toEqual({ cell: 2, ox: 1, oy: 1 })
    expect(fit({ w: 13, h: 13 }, 22, 22)).toEqual({ cell: 2, ox: -2, oy: -2 })
    expect(fit({ w: 14, h: 10 }, 42, 42)).toEqual({ cell: 3, ox: 0, oy: 6 })
    expect(fit({ w: 13, h: 15 }, 12, 12).cell).toBe(1)
  })

  it('значок-действие можно оставить плоским', () => {
    expect(volFor('i-chev-r')).toBeNull()
    expect(volFor('i-arrow-r')).toBeNull()
  })
})

describe('разделы гардероба', () => {
  it('у каждого раздела объёмный значок', () => {
    for (const k of ['looks', 'cases', 'shop', 'skin', 'cape', 'head', 'body', 'back', 'pet', 'emote']) expect(volFor('i-ws-' + k)).not.toBeNull()
  })
  it('служебные крестик и галочка плоские', () => {
    expect(volFor('i-x')).toBeNull()
    expect(volFor('i-check')).toBeNull()
  })
})
