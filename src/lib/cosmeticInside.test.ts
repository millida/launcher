import { expect, test } from 'bun:test'
import type { Mesh, Object3D } from 'three'
import { buildCosmetic } from './cosmeticModel'

;(globalThis as { document?: unknown }).document = { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) }

const MODEL = {
  'minecraft:geometry': [
    {
      description: { texture_width: 64, texture_height: 64 },
      bones: [{ name: 'head', pivot: [0, 24, 0], cubes: [{ origin: [-4, 24, 0], size: [8, 8, 0], uv: { north: { uv: [8, 16], uv_size: [8, 8] } } }, { origin: [-4, 24, 2], size: [8, 8, 0], uv: { north: { uv: [16, 16], uv_size: [-8, 8] } } }] }],
    },
  ],
}

test('a face takes its picture from inside its piece, by less than a hundredth of a point, a mirrored one too', () => {
  const uvs: number[] = []
  for (const { object } of buildCosmetic(MODEL, 'x.png', 'HAT')) object.traverse((n: Object3D) => (n as Mesh).isMesh && uvs.push(...((n as Mesh).geometry.getAttribute('uv').array as Float32Array)))
  expect(uvs.length).toBe(24)
  uvs.forEach((share, i) => {
    const at = share * 64, [low, high] = i % 2 ? [40, 48] : [8, 16]
    expect(at).toBeGreaterThan(low!)
    expect(at).toBeLessThan(high!)
    expect(Math.min(at - low!, high! - at)).toBeLessThan(0.01)
  })
})
