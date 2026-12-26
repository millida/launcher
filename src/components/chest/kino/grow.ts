import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial, MeshStandardMaterial, Object3D, RGBADepthPacking, Vector3 } from 'three'
import { bark, Canvas16, hash, PAL, pick, type Skin } from './paint'
import { withRim } from './stage'

/** Блок, что вырастает в свой миг: `b` — когда, 0…1. */
export interface Bud {
  p: Vector3
  b: number
  s: number
}

/** Дерево великан: корни, ствол, ветви, крона шарами — всё растёт блок за блоком, от земли вверх. */
export function giant(cx: number, cz: number): { logs: Bud[]; leaves: Bud[] } {
  const logs = new Map<string, Bud>(), leaves = new Map<string, Bud>()
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
  const log = (x: number, y: number, z: number, b: number, s = 1) => {
    const p = V(Math.round(x), Math.round(y), Math.round(z)), k = p.toArray().join()
    const was = logs.get(k)
    if (!was || was.b > b) logs.set(k, { p, b, s })
  }
  const bend = (y: number) => [cx + Math.sin(y * 0.3) * 0.9, cz + Math.cos(y * 0.26) * 0.5 - 0.5] as const
  for (let y = 0; y < 15; y++) {
    const [x0, z0] = bend(y), r = y < 2 ? 2.3 : y < 9 ? 1.6 : 1.1
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (Math.hypot(x, z) <= r) log(x0 + x, y, z0 + z, 0.12 + (y / 15) * 0.42)
  }
  // Корни расходятся лапами и сходят в землю; туда, где встанет герой, корень короче.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + 0.35, front = Math.sin(a) > 0.86
    for (let r = 2; r < (front ? 4 : 7); r++) {
      const w = a + Math.sin(r * 0.9 + i) * 0.14, s = 1.12 - (r - 2) * 0.13, p = V(cx + Math.cos(w) * r, 0.5 + s * 0.5 - 0.12 - (r - 2) * 0.13, cz + Math.sin(w) * r)
      logs.set('root' + i + r, { p, b: 0.02 + r * 0.012, s })
    }
  }
  const ball = (o: Vector3, r: number, b: number, seed: number) => {
    const R = Math.ceil(r)
    for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) {
      const d = Math.hypot(x, y * 1.2, z) + (hash(x + seed, z, y) - 0.5) * 0.9
      if (d > r || d < r - 1.9) continue
      const p = V(Math.round(o.x) + x, Math.round(o.y) + y, Math.round(o.z) + z), k = p.toArray().join()
      if (!leaves.has(k) && !logs.has(k)) leaves.set(k, { p, b: b + (d / r) * 0.14 + hash(z, x, y) * 0.07, s: 1 })
    }
  }
  const tips: [Vector3, number][] = []
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 6.283 + 0.5, y0 = 8 + (i % 3) * 1.6, [x0, z0] = bend(y0)
    let p = V(x0, y0, z0)
    for (let r = 0; r < 6; r++) (p = V(x0 + Math.cos(a) * r, y0 + r * 0.62, z0 + Math.sin(a) * r)), log(p.x, p.y, p.z, 0.42 + r * 0.03)
    tips.push([p, 3 + hash(i, 3) * 0.9])
  }
  tips.push([V(cx, 17, cz), 4.4])
  tips.forEach(([p, r], i) => ball(p, r, 0.56 + (i % 4) * 0.03, i * 7))
  return { logs: [...logs.values()], leaves: [...leaves.values()] }
}

/** Блоки, что растут: раздулись с отскоком и встали. `uG` — насколько вырос весь куст. */
export class Sprout {
  readonly mesh: InstancedMesh
  readonly mat: MeshStandardMaterial
  readonly u = { uG: { value: 0 }, uT: { value: 0 }, uSway: { value: 0 } }
  constructor(buds: Bud[], skin: Skin, sway: number, tint: [number, number] = [0.78, 1.16]) {
    const map = new Canvas16(16, 16)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) map.set(x, y, skin(x, y, 16, 16, 4))
    this.mat = new MeshStandardMaterial({ map: map.texture(), alphaTest: 0.5, roughness: 0.86, metalness: 0 })
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
    this.u.uSway.value = sway
    for (const m of [this.mat, depth])
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.u)
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aB; uniform float uG, uT, uSway;')
          .replace('#include <begin_vertex>', 'float gk = clamp((uG - aB) * 6.5, 0., 1.); gk = gk <= 0. ? 0. : 1. + 2.7 * pow(gk - 1., 3.) + 1.7 * pow(gk - 1., 2.); vec3 transformed = position * gk + vec3(sin(uT * 1.3 + aB * 31.), sin(uT * 1.7 + aB * 47.) * .5, cos(uT * 1.1 + aB * 23.)) * uSway;')
      }
    withRim(this.mat, 0.7)
    const g = new BoxGeometry(1, 1, 1)
    g.setAttribute('aB', new InstancedBufferAttribute(new Float32Array(buds.map((b) => b.b)), 1))
    this.mesh = new InstancedMesh(g, this.mat, buds.length)
    this.mesh.customDepthMaterial = depth
    const o = new Object3D(), c = new Color()
    buds.forEach((b, i) => {
      o.position.copy(b.p)
      o.scale.setScalar(b.s)
      // Повёрнут на четверть наугад: одинаковая картинка не читается рядами.
      o.rotation.set(0, Math.floor(hash(i, 5) * 4) * 1.5708, 0)
      o.updateMatrix()
      this.mesh.setMatrixAt(i, o.matrix)
      this.mesh.setColorAt(i, c.setScalar(tint[0] + hash(i, 9) * (tint[1] - tint[0])))
    })
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
  }
}
const LEAF = ['#1f5a24', '#2f7a2c', '#459a38', '#62b848', '#8bd45e', '#b8ec84']
export const oakBark: Skin = bark(7, PAL.oak)
export const crown: Skin = (x, y) => pick(LEAF, 0.42 + (hash(x >> 1, y >> 1, 3) - 0.5) * 0.5 + (hash(x, y, 4) - 0.5) * 0.34 + (y < 3 ? 0.14 : 0))
