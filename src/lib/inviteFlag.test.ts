import { describe, expect, test } from 'bun:test'
import geometry from './inviteFlag.geo.json'
import { CLOTH, FLAG_SEATS_MAX, flagCode, flagFaces } from './inviteFlag'
import { readCosmeticMesh } from './cosmeticGeometry'

describe('faces on the flag', () => {
  test('every number of friends fits the cloth, faces are sharp and do not overlap', () => {
    for (let n = 1; n <= FLAG_SEATS_MAX; n++) {
      const faces = flagFaces(n)
      expect(faces.length).toBe(n)
      const taken = new Set<string>()
      for (const { x, y, size } of faces) {
        expect(size % 8).toBe(0)
        expect(x >= 3 && y >= 3 && x + size <= CLOTH.w - 3 && y + size <= CLOTH.h - 3).toBe(true)
        for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) taken.add(x + i + ':' + (y + j))
      }
      expect(taken.size).toBe(faces.reduce((sum, f) => sum + f.size * f.size, 0))
    }
  })

  test('nobody yet is an empty cloth, more friends than seats keep the first ones', () => {
    expect(flagFaces(0)).toEqual([])
    expect(flagFaces(120)).toEqual(flagFaces(FLAG_SEATS_MAX))
  })
})

test('the shot on disk is renewed by a new friend, a counted friend and a new material', () => {
  const a = { nickname: 'Kirpich', counted: true }
  const b = { nickname: 'Fedya', counted: false }
  const codes = [flagCode('wood', [a]), flagCode('copper', [a]), flagCode('wood', [a, b]), flagCode('wood', [a, { ...b, counted: true }]), flagCode('wood', [])]
  expect(new Set(codes).size).toBe(codes.length)
  expect(flagCode('wood', [a])).toBe(codes[0]!)
})

test('the model is read like any item of the back', () => {
  expect(readCosmeticMesh(geometry, 0)?.textureWidth).toBe(64)
})
