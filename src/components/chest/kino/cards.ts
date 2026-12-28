import { DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Mesh, MeshStandardMaterial, CylinderGeometry, Object3D, PlaneGeometry, Quaternion, ShaderMaterial, AdditiveBlending, Color, Vector3 } from 'three'
import { NOISE } from './glsl'
import { Canvas16, hash, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Реквизит фокусника для «Шапок»: колода, шляпы шести фасонов и луч прожектора. */
const PIPS = {
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  spade: ['...#...', '..###..', '.#####.', '#######', '.#.#.#.', '..###..'],
  club: ['..###..', '..###..', '##.#.##', '#######', '##.#.##', '..###..'],
  gem: ['...#...', '..###..', '.#####.', '.#####.', '..###..', '...#...'],
} as const
const CW = 13, CH = 19, KINDS = ['heart', 'spade', 'club', 'gem'] as const
function deck() {
  const map = new Canvas16(CW * 5, CH)
  const paper: RGBA = rgb('#f4f0e2'), shade: RGBA = rgb('#cfc8b4')
  KINDS.forEach((kind, k) => {
    const ink = kind === 'heart' || kind === 'gem' ? rgb('#d3202c') : rgb('#16241c')
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const e = Math.min(x, y, CW - 1 - x, CH - 1 - y), big = PIPS[kind][y - 7]?.[x - 3] === '#'
      const tag = (x === 2 && (y === 2 || y === 3)) || (x === CW - 3 && (y === CH - 3 || y === CH - 4))
      map.set(k * CW + x, y, big || tag ? ink : e === 0 ? shade : paper)
    }
  })
  // Рубашка: изумрудная решётка в рамке.
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { const e = Math.min(x, y, CW - 1 - x, CH - 1 - y); map.set(4 * CW + x, y, e === 0 ? paper : e === 1 ? rgb('#0c5a34') : (x + y) % 4 === 0 || (x - y + 40) % 4 === 0 ? rgb('#7af0b0') : rgb('#12804a')) }
  return map.texture()
}
export const CARDS = 150
export class Cards {
  readonly mesh: InstancedMesh
  readonly mat: MeshStandardMaterial
  private readonly o = new Object3D()
  constructor(size: number) {
    const g = new PlaneGeometry(size * 0.68, size)
    this.mat = new MeshStandardMaterial({ map: deck(), side: DoubleSide, roughness: 0.6, metalness: 0, color: '#c9c4b8' })
    this.mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK; varying float vKind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aK;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind;')
        .replace('#include <map_fragment>', 'vec2 cu = vec2(((gl_FrontFacing ? floor(vKind + .5) : 4.) + clamp(vMapUv.x, .002, .998)) / 5., vMapUv.y); vec4 cc = texture2D(map, cu); diffuseColor *= cc;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * .05;')
    }
    withRim(this.mat, 0.25)
    g.setAttribute('aK', new InstancedBufferAttribute(new Float32Array(Array.from({ length: CARDS }, (_, i) => Math.floor(hash(i, 3) * 4))), 1))
    this.mesh = new InstancedMesh(g, this.mat, CARDS)
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
  }
  /** Где карта `i`: место, поворот, размер; ноль — нет её. */
  put(i: number, p: Vector3, q: Quaternion, k: number) {
    this.o.position.copy(p), this.o.quaternion.copy(q), this.o.scale.setScalar(Math.max(1e-4, k)), this.o.updateMatrix()
    this.mesh.setMatrixAt(i, this.o.matrix)
  }
  done() {
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

const SILK = ['#0b0d12', '#151920', '#1f252e', '#2d3540', '#434d5a'] as const
const JADE = ['#0a4a2c', '#12804a', '#1fb868', '#5aeaa0', '#c8ffe0'] as const
const GOLD = ['#5a3208', '#9a5e14', '#d6952a', '#f8c850', '#ffeaa0'] as const
const ROSE = ['#5a0a16', '#8e1424', '#c8283a', '#f05060', '#ffb0b0'] as const
const PLUM = ['#1c1044', '#2f1c72', '#4a30a8', '#7452e0', '#b8a0ff'] as const
const felt = (pal: readonly string[], seed: number, q = 0.5): Skin => (x, y, w, h) => pick(pal, q + (hash(x, y, seed) - 0.5) * 0.18 + (y === 0 ? 0.26 : 0) - (y === h - 1 ? 0.16 : 0) - (x === w - 1 ? 0.1 : 0))
export type HatKind = 'top' | 'crown' | 'wizard' | 'jester' | 'cap' | 'bowler'
export const HATS: readonly HatKind[] = ['top', 'crown', 'wizard', 'jester', 'cap', 'bowler']
export class Hat {
  readonly root = new Group()
  constructor(kind: HatKind, scale: number) {
    const s = new Sculpt()
    s.bone('b', null)
    if (kind === 'top') s.box('b', [-7, 0, -7], [14, 1, 14], felt(SILK, 1, 0.55)).box('b', [-4.5, 1, -4.5], [9, 10, 9], felt(SILK, 2, 0.4)).box('b', [-4.8, 1, -4.8], [9.6, 2, 9.6], felt(JADE, 3, 0.55))
    if (kind === 'bowler') s.box('b', [-6.5, 0, -6.5], [13, 1, 13], felt(ROSE, 1, 0.4)).box('b', [-4.5, 1, -4.5], [9, 5, 9], felt(ROSE, 2, 0.42)).box('b', [-3.5, 6, -3.5], [7, 1, 7], felt(ROSE, 4, 0.55)).box('b', [-4.8, 1, -4.8], [9.6, 1.5, 9.6], felt(SILK, 3, 0.3))
    if (kind === 'crown') {
      s.box('b', [-5, 0, -5], [10, 3, 10], (x, y, _w, h) => (y === 1 && x % 3 === 1 ? pick(x % 2 ? ROSE : JADE, 0.7) : pick(GOLD, 0.62 + (hash(x, y, 5) - 0.5) * 0.3 + (y === 0 ? 0.2 : y === h - 1 ? -0.3 : 0))))
      for (const [x, z] of [[-5, -5], [3, -5], [-5, 3], [3, 3], [-1, -5], [-1, 3], [-5, -1], [3, -1]] as const) s.box('b', [x, 3, z], [2, x === -1 || z === -1 ? 4 : 3, 2], felt(GOLD, 6, 0.75))
    }
    if (kind === 'wizard') s.box('b', [-7, 0, -7], [14, 1, 14], felt(PLUM, 1, 0.42)).box('b', [-4.5, 1, -4.5], [9, 4, 9], (x, y, w, h, f) => (hash(x, y, 9) > 0.93 ? pick(GOLD, 0.9) : felt(PLUM, 2, 0.45)(x, y, w, h, f))).box('b', [-3.2, 5, -3.2], [6.4, 4, 6.4], felt(PLUM, 3, 0.5)).box('b', [-1.6, 9, -2.2], [4, 3, 4], felt(PLUM, 4, 0.55)).box('b', [0.4, 11.5, -1.2], [3, 2, 2], felt(PLUM, 5, 0.65)).box('b', [-4.8, 1, -4.8], [9.6, 1.4, 9.6], felt(GOLD, 6, 0.6))
    if (kind === 'jester') s.box('b', [-5, 0, -5], [10, 3, 10], (x) => pick(x % 4 < 2 ? JADE : ROSE, 0.55)).box('b', [-9, 3, -2], [7, 4, 4], felt(JADE, 2, 0.5), { turn: [0, 0, 0.5] }).box('b', [2, 3, -2], [7, 4, 4], felt(ROSE, 3, 0.5), { turn: [0, 0, -0.5] }).box('b', [-2, 3, -2], [4, 7, 4], felt(GOLD, 4, 0.6)).box('b', [-10.5, 0.6, -1], [2, 2, 2], felt(GOLD, 5, 0.9)).box('b', [8.5, 0.6, -1], [2, 2, 2], felt(GOLD, 6, 0.9)).box('b', [-1, 10, -1], [2, 2, 2], felt(GOLD, 7, 0.9))
    if (kind === 'cap') s.box('b', [-4.5, 0, -4.5], [9, 5, 9], (x, _y, _w, _h, f) => (f === 2 ? pick(JADE, 0.7) : pick(x % 5 === 2 ? JADE : ['#dfe6ea', '#f6fafb'], x % 5 === 2 ? 0.5 : 0.6))).box('b', [-4.5, 0, 4.5], [9, 1, 6], felt(JADE, 2, 0.6)).box('b', [-1, 5, -1], [2, 1, 2], felt(JADE, 3, 0.9))
    this.root.add(s.build(scale, { roughness: kind === 'crown' ? 0.28 : 0.7, metalness: kind === 'crown' ? 0.75 : 0.02 }).root)
  }
}

/** Прожектор: конус света с пылью, горячий у лампы. */
export class Spot {
  readonly mesh: Mesh
  readonly u = { uC: { value: new Color('#c8ffe0') }, uK: { value: 0 }, uT: { value: 0 } }
  constructor(top: number, bottom: number, long: number) {
    const g = new CylinderGeometry(top, bottom, long, 40, 1, true)
    g.translate(0, -long / 2, 0)
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'varying float vY, vF; varying vec3 vW; void main() { vY = uv.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 m = viewMatrix * w; vF = abs(dot(normalize(normalMatrix * normal), normalize(m.xyz))); gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying float vY, vF; varying vec3 vW; uniform vec3 uC; uniform float uK, uT; ${NOISE} void main() { float dust = .6 + .8 * vnoise(vW * vec3(1.1, .8, 1.1) + vec3(uT * .1, -uT * .14, 0.)); gl_FragColor = vec4(uC * pow(max(vF, 0.), 1.8) * mix(.1, 1., vY * vY) * dust * uK, 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }
  /** Лампа в `from`, пятно ложится в `to`. */
  aim(from: Vector3, to: Vector3) {
    this.mesh.position.copy(from)
    this.mesh.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), to.clone().sub(from).normalize())
  }
}

const VELVET = ['#020d08', '#052016', '#0a3423', '#114a33', '#1a6646', '#2c8a62'] as const
/** Бархат складками: тёмный, золото — кайма по краю и бахрома понизу. */
export const velvet = (seed: number, flip: boolean): Skin => (x, y, w, h) => {
  const e = flip ? x : w - 1 - x, foot = h - 1 - y
  if (foot < 2) return x % 2 ? pick(GOLD, 0.75) : pick(GOLD, 0.35)
  if (foot === 3 || e === 1) return pick(GOLD, 0.62)
  return pick(VELVET, 0.42 + Math.sin(x * 0.62 + seed) * 0.26 + (hash(x, y >> 2, seed) - 0.5) * 0.12)
}
