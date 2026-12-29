import { expect, test } from 'bun:test'
import { packFit, packRows, share } from './item-pack-fit.mjs'

const url = (name) => 'https://cdn.millida.net/cosmetics/previews/' + name
const item = (id, slot, preview, more = {}) => ({ id, slot, model: 'geometry.' + id, preview, ...more })

test('a picture changed in the catalog after the pack counts as missing, and so does the shot taken with it', () => {
  const rows = [['WING.1.png', 9, 'p'], ['HAT.1.png', 9, 'p'], ['WING', 9, 'a', 'WING.1.png']]
  const now = [item('WING', 'WINGS', url('WING.2.png')), item('HAT', 'HAT', url('HAT.1.png'))]
  const fit = packFit(rows, now)
  expect(fit.previews).toEqual({ all: 2, ok: 1, missing: ['WING'] })
  expect(fit.shots).toEqual({ all: 1, ok: 0, missing: ['WING'] })
  expect(share(fit.previews)).toBe(0.5)
})

test('a pack taken from the same catalog fits whole', () => {
  const fit = packFit([['WING.1.png', 9, 'p'], ['WING', 9, 'a', 'WING.1.png']], [item('WING', 'WINGS', url('WING.1.png'))])
  expect([share(fit.previews), share(fit.shots)]).toEqual([1, 1])
})

test('things of the team, things without a picture and things never shot are not asked for', () => {
  const fit = packFit([], [item('A', 'WINGS', url('a.png'), { staffOnly: true }), item('B', 'WINGS', null), item('PUPPY', 'PET', url('p.png'))])
  expect(fit.shots.all).toBe(0)
  expect(fit.previews.all).toBe(1)
})

test('the head of the pack is read, anything else is refused', () => {
  const head = Buffer.from(JSON.stringify({ v: 1, art: 'v4', rows: [['x.png', 0, 'p']] }))
  const file = Buffer.alloc(8 + head.length)
  file.writeUInt32LE(0x3150494d, 0)
  file.writeUInt32LE(head.length, 4)
  head.copy(file, 8)
  expect(packRows(file)).toEqual([['x.png', 0, 'p']])
  expect(() => packRows(Buffer.alloc(16))).toThrow()
})
