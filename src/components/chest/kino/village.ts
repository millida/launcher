import { AdditiveBlending, BufferAttribute, Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three'
import type { Kind, Slab } from './isle'
import { hash } from './paint'
import { spruce } from './worlds'

/** Новогодняя деревня: площадь, домики с тёплыми окнами, большая ель. Всё, на чём висит гирлянда, отдаёт места лампочек. */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
export interface Bulb {
  p: Vector3
  /** Каким ударом зажигается: 0, 1 или 2; дробь — волна внутри удара. */
  order: number
}
export const TREE = { x: -9, z: -8, h: 21 }

export function village() {
  const out = new Map<string, Kind>(), caps: Slab[] = [], bulbs: Bulb[] = [], pipes: Vector3[] = []
  const none = new Quaternion()
  const cap = (x: number, y: number, z: number, h = 0.26) => caps.push({ at: V(x, y + 0.5 + h / 2 - 0.02, z), turn: none, size: [1.04, h, 1.04], kind: 'snow' })
  const R = 34
  const rise = (x: number, z: number) => { const r = Math.hypot(x, z * 0.9); return r < 12 ? 0 : Math.round(Math.pow((r - 12) / 22, 1.5) * 9 + Math.sin(x * 0.31 + z * 0.2) * 0.9) }
  for (let x = -R; x <= R; x++)
    for (let z = -R; z <= 24; z++) {
      if (Math.hypot(x, z * 0.9) > R + hash(x, z, 1) * 2) continue
      const y = rise(x, z)
      out.set(key(x, y, z), 'snow')
      for (let k = 1; k < 3; k++) out.set(key(x, y - k, z), 'dirt')
    }
  // Площадь: мощёный круг под снегом.
  for (let x = -5; x <= 5; x++) for (let z = -5; z <= 6; z++) if (Math.hypot(x, z) < 5.4 && hash(x, z, 5) > 0.3) out.set(key(x, 0, z), 'ruin')

  /** Дом с двускатной крышей: конёк вдоль z или вдоль x. */
  const house = (cx: number, cz: number, w: number, d: number, h: number, along: 'x' | 'z', seed: number) => {
    const y0 = rise(cx, cz)
    for (let x = -w; x <= w; x++)
      for (let z = -d; z <= d; z++) {
        const edge = Math.abs(x) === w || Math.abs(z) === d
        if (!edge) continue
        const corner = Math.abs(x) === w && Math.abs(z) === d
        for (let y = 1; y <= h; y++) {
          const u = Math.abs(x) === w ? z : x
          const win = !corner && y === 2 && Math.abs(u) % 2 === (seed % 2 ? 0 : 1) && hash(u, x + z, seed) > 0.12
          out.set(key(cx + x, y0 + y, cz + z), corner ? 'log' : win ? 'window' : 'plank')
        }
        for (let y = 0; y > -3; y--) out.set(key(cx + x, y0 + y, cz + z), 'ruin')
      }
    const half = along === 'z' ? w + 1 : d + 1, len = along === 'z' ? d + 1 : w + 1
    for (let k = 0; k <= half; k++)
      for (let l = -len; l <= len; l++)
        for (const s of k === half ? [0] : [-1, 1]) {
          const off = s * (half - k)
          const x = cx + (along === 'z' ? off : l), z = cz + (along === 'z' ? l : off), y = y0 + h + 1 + k
          out.set(key(x, y, z), 'roof')
          cap(x, y, z, 0.34)
          // Фронтон под крышей, чтобы чердак не просвечивал.
          if (Math.abs(l) === len - 1) for (let b = y0 + h + 1; b < y; b++) out.set(key(x, b, z), 'plank')
          if (k === 0 && l % 1 === 0) for (const q of [-0.25, 0.25]) bulbs.push({ p: V(x + (along === 'z' ? s * 0.56 : q), y - 0.42, z + (along === 'z' ? q : s * 0.56)), order: Math.min(1.9, 0.1 + Math.hypot(x, z) / 26) })
        }
    const px = cx + (along === 'z' ? w - 1 : 1), pz = cz + (along === 'z' ? 1 : d - 1)
    for (let y = y0 + h; y < y0 + h + half + 2; y++) out.set(key(px, y, pz), 'ruin')
    cap(px, y0 + h + half + 1, pz)
    pipes.push(V(px, y0 + h + half + 2.2, pz))
  }
  house(11, -7, 3, 3, 3, 'z', 1)
  house(-15, 2, 3, 2, 3, 'x', 2)
  house(15, 5, 2, 3, 3, 'x', 3)
  house(3, -17, 4, 2, 3, 'x', 4)
  house(-19, -15, 3, 3, 4, 'z', 5)
  house(20, -18, 3, 3, 4, 'x', 6)
  house(-9, 14, 2, 2, 3, 'z', 7)

  // Большая ель и гирлянда по спирали.
  spruce2(out, caps, bulbs)
  for (const [x, z, h] of [[-24, -5, 12], [25, -6, 13], [-14, -22, 14], [12, -25, 15], [-27, -20, 14], [28, -24, 15], [-20, 11, 12], [22, 14, 12], [-26, 6, 13], [27, 5, 13]] as const) spruce(out, caps, x, rise(x, z) + 1, z, h, x * 5 + z)
  // Провода над площадью: от ели к дому, провисают.
  for (const [a, b] of [[V(TREE.x + 2, 9, TREE.z + 2), V(11, 7.6, -4)], [V(-12, 6.6, 1), V(-1.5, 10.5, 9)], [V(13, 6.6, 4), V(1.5, 10.8, 9)]] as const)
    for (let i = 1; i < 26; i++) {
      const k = i / 26, p = a.clone().lerp(b, k)
      p.y -= Math.sin(k * Math.PI) * 1.9
      bulbs.push({ p, order: 0.55 + k * 0.5 })
    }
  return { blocks: out, caps, bulbs, pipes }
}

/** Ель выше голема: ярусы шире, лапы гуще, шар и свеча на каждом конце. */
function spruce2(out: Map<string, Kind>, caps: Slab[], bulbs: Bulb[]) {
  const { x, z, h } = TREE, none = new Quaternion()
  for (let i = 1; i < h; i++) out.set(key(x, i, z), 'log')
  for (let i = 3; i <= h; i++) {
    const k = 1 - (i - 3) / (h - 2), r = i === h ? 0.4 : (i % 3 === 0 ? 1 : i % 3 === 1 ? 0.74 : 0.5) * (0.9 + k * 5.4)
    for (let a = -7; a <= 7; a++)
      for (let b = -7; b <= 7; b++) {
        const d = Math.hypot(a, b)
        if (d > r + 0.2 || (d > r - 0.7 && hash(x + a, z + b + i, 77) > 0.78)) continue
        if (d < r - 2.2 && d > 0.5) continue
        out.set(key(x + a, i, z + b), 'pine')
        if (i % 3 === 0 && hash(a, b, i) > 0.35) caps.push({ at: V(x + a, i + 0.6, z + b), turn: none, size: [1.02, 0.22, 1.02], kind: 'snow' })
      }
  }
  const turns = 8.5, n = 330
  for (let i = 0; i < n; i++) {
    const k = i / n, y = 3 + k * (h - 3.4), r = (1 - k) * 5.6 + 1.0, a = k * turns * Math.PI * 2
    bulbs.push({ p: V(x + Math.cos(a) * r, y + Math.sin(a * 3) * 0.12, z + Math.sin(a) * r), order: 0.05 + k * 2.75 })
  }
}

/** Гирлянда: лампочка — точка с ореолом, зажигается по очереди и переливается. */
export class Garland {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uLit: { value: 0 }, uK: { value: 1 }, uC: { value: ['#ff3a3a', '#ffc23a', '#3aff8a', '#3aa8ff', '#ff5ad0'].map((c) => new Color(c)) } }
  constructor(list: Bulb[]) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('aP', new InstancedBufferAttribute(new Float32Array(list.flatMap((b) => [b.p.x, b.p.y, b.p.z, b.order])), 4))
    g.setAttribute('aN', new InstancedBufferAttribute(new Float32Array(list.map((_, i) => i)), 1))
    g.instanceCount = list.length
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute vec4 aP; attribute float aN; varying vec2 vP; varying vec3 vC; varying float vL; uniform float uT, uLit; uniform vec3 uC[5]; void main() { vP = position.xy * 2.; float on = smoothstep(aP.w, aP.w + .06, uLit); float pop = on * (1. - smoothstep(aP.w + .06, aP.w + .42, uLit)); int k = int(mod(aN, 5.)); vC = uC[k]; float tw = .72 + .28 * sin(uT * 3.1 + aN * 1.9) * sin(uT * 1.3 + aN * .7); vL = mix(.05, tw, on) + pop * 1.3; vec4 m = viewMatrix * vec4(aP.xyz, 1.); m.xy += position.xy * (mix(.34, 1.15, on) + pop * 1.3); m.z += .3; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'varying vec2 vP; varying vec3 vC; varying float vL; uniform float uK; void main() { float r = length(vP); float core = step(max(abs(vP.x), abs(vP.y)), .16); float a = exp(-r * r * 9.) * .9 + exp(-r * 4.2) * .3 * (1. - smoothstep(.7, 1., r)); gl_FragColor = vec4((vC * a * 2.4 + mix(vC, vec3(1.), .65) * core * 5.) * vL * uK, 1.); }',
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }
}

/** Салют-снежинка: искры летят не шаром, а по узору, зависают и осыпаются. */
export class Flake {
  readonly mesh: Mesh
  readonly u = { uT: { value: -1 }, uR: { value: 12 }, uK: { value: 1 }, uFall: { value: 1 }, uA: { value: new Color('#ffffff') }, uB: { value: new Color('#5ac8ff') }, uC: { value: new Color('#ffc65a') } }
  private t0 = Infinity
  /** `wings` — вместо снежинки пара крыльев из света: кость и веер перьев. */
  constructor(radius: number, seed = 1, shape: 'flake' | 'wings' = 'flake') {
    const pts: number[] = [], rnd: number[] = []
    const add = (x: number, y: number, n: number) => { for (let i = 0; i < n; i++) pts.push(x + (hash(pts.length, 1, seed) - 0.5) * 0.028, y + (hash(pts.length, 2, seed) - 0.5) * 0.028, Math.hypot(x, y)), rnd.push(hash(pts.length, 3, seed), hash(pts.length, 4, seed)) }
    if (shape === 'wings')
      for (const s of [-1, 1]) {
        const bone = (k: number) => [s * (0.07 + k * 0.86), 0.02 + Math.sin(k * 2.3) * 0.5 - k * k * 0.12] as const
        for (let i = 0; i < 70; i++) { const [x, y] = bone(i / 69); add(x, y, 3) }
        for (let i = 0; i < 13; i++) {
          const k = 0.1 + (i / 12) * 0.9, [bx, by] = bone(k), a = -Math.PI / 2 + s * (0.1 + k * k * 0.95), len = 0.34 + Math.sin(k * 2.6) * 0.5
          for (let j = 0; j < 38; j++) { const q = j / 37, bend = q * q * 0.12 * s; add(bx + Math.cos(a) * len * q + bend, by + Math.sin(a) * len * q, q > 0.8 ? 1 : 2) }
        }
        for (let i = 0; i < 9; i++) {
          const k = 0.12 + (i / 8) * 0.72, [bx, by] = bone(k), a = -Math.PI / 2 + s * (0.05 + k * 0.7), len = 0.18 + Math.sin(k * 2.6) * 0.16
          for (let j = 0; j < 14; j++) add(bx + Math.cos(a) * len * (j / 13), by - 0.03 + Math.sin(a) * len * (j / 13), 2)
        }
      }
    else for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3 + Math.PI / 6, cx = Math.cos(a), cy = Math.sin(a)
      const line = (r0: number, r1: number, off: number, n: number) => { for (let i = 0; i < n; i++) { const r = r0 + ((r1 - r0) * i) / (n - 1); add(cx * r0 + Math.cos(a + off) * (r - r0), cy * r0 + Math.sin(a + off) * (r - r0), 2) } }
      line(0.04, 1, 0, 46)
      for (const [at, len] of [[0.3, 0.2], [0.5, 0.3], [0.7, 0.2], [0.86, 0.1]] as const) for (const s of [-1, 1]) line(at, at + len, (s * Math.PI) / 3, Math.round(len * 46))
      for (let i = 0; i < 9; i++) { const b = a + ((i / 9) * Math.PI) / 3, r = 0.2 / Math.cos((((i / 9) * Math.PI) / 3) - Math.PI / 6) * Math.cos(Math.PI / 6); add(Math.cos(b) * r, Math.sin(b) * r, 2) }
    }
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('aO', new InstancedBufferAttribute(new Float32Array(pts), 3))
    g.setAttribute('aR', new InstancedBufferAttribute(new Float32Array(rnd), 2))
    g.instanceCount = rnd.length / 2
    this.u.uR.value = radius
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute vec3 aO; attribute vec2 aR; uniform float uT, uR, uFall; uniform vec3 uA, uB, uC; varying vec2 vP; varying vec3 vC; float pos(float t) { return 1. - exp(-t * 3.6); } void main() { vP = position.xy * 2.; float e = pos(uT), e0 = pos(max(0., uT - .03)); float old = max(0., uT - .9 - aR.x * .7) * uFall; vec4 m = modelViewMatrix * vec4(aO.xy * uR * e + vec2(sin(aR.y * 30. + uT) * old * .5, -old * old * .55), 0., 1.); vec4 q = modelViewMatrix * vec4(aO.xy * uR * e0, 0., 1.); vec2 d = m.xy - q.xy; float l = length(d); vec2 n = l > 1e-4 ? d / l : vec2(0., 1.); float s = .2 + aR.x * .16; m.xy += n * position.y * (s + l * 1.6) + vec2(n.y, -n.x) * position.x * s; float tw = .55 + .75 * step(.35, fract(uT * (2. + aR.x * 5.) + aR.y * 7.)); vC = mix(mix(uA, uB, smoothstep(.1, .7, aO.z)), uC, smoothstep(.72, 1., aO.z)) * tw * (1. + 5. * exp(-uT * 5.)) * (1. - smoothstep(0., 2.2, old)); gl_Position = projectionMatrix * m; }',
      fragmentShader: 'varying vec2 vP; varying vec3 vC; uniform float uK; void main() { float r = length(vP); gl_FragColor = vec4(vC * (exp(-r * r * 6.) * 1.3 + smoothstep(.36, .2, r) * 1.6) * uK, 1.); }',
    }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 3
  }
  fire(t: number) {
    this.t0 = t
  }
  update(t: number) {
    this.u.uT.value = t - this.t0
    this.mesh.visible = t >= this.t0
  }
}
