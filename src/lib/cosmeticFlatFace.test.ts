import { describe, expect, test } from 'bun:test'
import { faceFlat, readCosmeticMesh } from './cosmeticGeometry'

const plane = {
  'minecraft:geometry': [
    {
      description: { identifier: 'geometry.crown', texture_width: 64, texture_height: 64 },
      bones: [
        {
          name: 'head',
          pivot: [0, 24, 0],
          cubes: [{ origin: [-9.5, 29.5, 0], size: [19, 10, 0], uv: { up: { uv: [0, 54], uv_size: [19, 0] }, east: { uv: [0, 54], uv_size: [0, 10] }, north: { uv: [0, 54], uv_size: [19, 10] } } }],
        },
      ],
    },
  ],
}

describe('торцы плоскости без толщины', () => {
  test('торец плоскости плоский, её лицо и грань коробки - нет', () => {
    expect(faceFlat([19, 10, 0], 'up')).toBe(true)
    expect(faceFlat([19, 10, 0], 'east')).toBe(true)
    expect(faceFlat([19, 10, 0], 'north')).toBe(false)
    expect(faceFlat([4, 4, 4], 'down')).toBe(false)
  })

  test('у раздутой плоскости короны остаётся только лицевая грань', () => {
    const mesh = readCosmeticMesh(plane, 0.05)
    const quads = mesh?.bones.flatMap((bone) => bone.quads) ?? []
    expect(quads.length).toBe(1)
  })
})
