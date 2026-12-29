import { expect, test } from 'bun:test'
import { MeshLambertMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three'
import { innerTexture } from '../../../lib/darkMaterial'

const box = new Map<string, string>()
globalThis.localStorage ??= { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k), clear: () => box.clear(), key: () => null, length: 0 }
const { newCells, patch } = await import('./item3d')

/** What the card is given to build: the shaders after everything that writes itself into them. */
const built = (material: MeshLambertMaterial) => {
  const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader }
  material.onBeforeCompile(shader as unknown as WebGLProgramParametersWithUniforms, null as unknown as WebGLRenderer)
  return shader
}

test('the edge of a picture never shows the neighbour one: in the shop, on the hero and in the prize of a chest', () => {
  const card = new MeshLambertMaterial()
  innerTexture(card)
  const prize = new MeshLambertMaterial()
  innerTexture(prize)
  patch(prize, newCells())
  for (const material of [card, prize]) {
    const { vertexShader, fragmentShader } = built(material)
    for (const glsl of [vertexShader, fragmentShader]) {
      expect(glsl).toContain('centroid varying vec2 vMapUv')
      expect(glsl).toContain('centroid varying vec2 vEmissiveMapUv')
    }
  }
  expect(built(prize).fragmentShader, 'the cells of the prize are still there').toContain('uShow')
})
