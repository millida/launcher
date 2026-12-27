import { BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { type Kind } from './isle'
import { hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
/** Радиус песка, верх стены, на каком ярусе сидят. */
export const PIT = 12
const WALL = 4
/** Восемь жаровен на стене: углы от зрителя. Позади героя и подписи — просвет. */
export const FIRES = [0.62, 1.2, 1.94, 2.52, 3.76, 4.34, 5.08, 5.66]
export const brazier = (a: number) => new Vector3(Math.sin(a) * 13.4, WALL + 2.6, Math.cos(a) * 13.4)

/** Арена: песок, стена с воротами, трибуны ступенями, над ними разбитая стена с арками — сквозь них видно небо. */
export function arena(): { blocks: Map<string, Kind>; seats: { p: Vector3; a: number }[] } {
  const b = new Map<string, Kind>(), seats: { p: Vector3; a: number }[] = []
  const R = 24
  for (let x = -R; x <= R; x++)
    for (let z = -R; z <= R; z++) {
      const r = Math.hypot(x, z)
      if (r > R + 0.3) continue
      const a = Math.atan2(x, z), n = hash(x, z, 3)
      if (r < PIT) {
        const ring = r > 7.4 && r < 8.6
        b.set(key(x, 0, z), r < 3.4 ? (r > 2.4 ? 'carved' : 'sandbrick') : ring ? 'sandbrick' : 'sand')
        b.set(key(x, -1, z), 'sand')
        // Мелкий щебень и сломанные плиты: на арене уже дрались.
        if (r > 9.5 && n > 0.965) b.set(key(x, 1, z), 'sandbrick')
        continue
      }
      // Ворота по сторонам: тёмный проём с решёткой.
      const gate = Math.min(Math.abs(x), Math.abs(z)) < 1.6 && r < 15
      if (r < 14.4) {
        for (let y = 0; y < WALL; y++) if (!(gate && y > 0 && y < 4)) b.set(key(x, y, z), y === WALL - 1 ? 'carved' : 'sandbrick')
        if (gate) b.set(key(x, WALL - 1, z), 'carved')
        if (gate && r > 13.4) for (let y = 1; y < WALL; y++) b.set(key(x, y, z), 'black')
        b.set(key(x, WALL, z), r < 13.2 ? 'sandbrick' : 'plank')
        continue
      }
      if (r < 21.6) {
        const tier = Math.floor((r - 14.4) / 1.8), top = WALL + tier * 2
        const stair = Math.abs(((a + Math.PI / 8 + 20 * Math.PI) % (Math.PI / 4)) - Math.PI / 8) * r < 0.9
        for (let y = top - 2; y <= top; y++) b.set(key(x, y, z), stair ? 'sandbrick' : y === top ? 'plank' : 'sand')
        if (!stair && (r - 14.4) % 1.8 < 1 && n > 0.1) seats.push({ p: new Vector3(x, top + 0.5, z), a: a + Math.PI })
        continue
      }
      // Внешняя стена: арки в ряд, верх выщерблен.
      const step = Math.PI / 14, u = (((a + 20 * Math.PI) % step) - step / 2) * r, q = Math.floor((a + 20 * Math.PI) / step)
      const high = 21 + Math.round(Math.sin(a * 2 + 1.1) * 3 + Math.sin(a * 5) * 1.6) + (hash(q, 1, 5) > 0.7 ? -4 : 0) - Math.floor(hash(x, z, 8) * 2)
      for (let y = 10; y < high; y++) {
        const hole = Math.abs(u) < 1.5 && ((y > 13 && y < 17 - (Math.abs(u) > 0.8 ? 1 : 0)) || (y > 18 && y < 21))
        if (!hole) b.set(key(x, y, z), y === 17 || y === 12 ? 'carved' : 'sandbrick')
      }
    }
  for (const a of FIRES) {
    const p = brazier(a), x = Math.round(p.x), z = Math.round(p.z)
    b.set(key(x, WALL + 1, z), 'black'), b.set(key(x, WALL + 2, z), 'magma')
  }
  return { blocks: b, seats }
}

/** Клинок: рисунок по точкам, диагональ, как у предмета в руке, выдавлен на точку вглубь. Ось — вдоль лезвия, остриё к +Y, середина в нуле. */
const EDGE: Record<Steel, readonly string[]> = {
  diamond: ['#0b3b44', '#12707a', '#22b5b8', '#56ece4', '#b8fff6', '#ffffff'],
  gold: ['#5a2c05', '#a85d0e', '#e79a1c', '#ffcd3f', '#fff08a', '#ffffff'],
  iron: ['#2a2e38', '#59606e', '#959dab', '#cfd5de', '#f2f5f9', '#ffffff'],
  nether: ['#0c0a10', '#231e28', '#3c3542', '#5d5463', '#8b8092', '#cbbfd0'],
}
export type Steel = 'diamond' | 'gold' | 'iron' | 'nether'
export const STEELS: readonly Steel[] = ['diamond', 'gold', 'iron', 'nether']
const N = 24
/** Длина клинка при масштабе 1. */
export const LONG = N * Math.SQRT2
function dot(x: number, y: number, steel: Steel): { c: RGBA; m: number } | null {
  const u = (x + y) / 2, v = x - y, pal = EDGE[steel], av = Math.abs(v)
  if (u > 6.4) {
    // Лезвие: светлая кромка, дол посередине, тёмный обух; остриё сходит на нет.
    const wide = Math.min(3, (N - 1 - u) * 2 + 0.6)
    if (av > wide) return null
    const line = v === 0 ? 0.32 : v === -1 ? 0.62 : v === 1 ? 0.5 : v === -2 ? 0.96 : v === 2 ? 0.76 : 0.08
    return { c: pick(pal, line + (Math.floor(u) % 7 === 0 && av < 2 ? 0.14 : 0)), m: 1 }
  }
  if (u > 4.4) {
    if (av > 7) return null
    return { c: av > 5 ? pick(PAL.lava, 0.72) : v === 0 && u > 5 ? rgb('#ff5a7a') : pick(['#4a2a08', '#8a5212', '#cf8a22', '#ffc94a', '#fff0a8'], (u > 5.4 ? 0.8 : 0.35) - (v > 0 ? 0.2 : 0)), m: 1 }
  }
  if (u > 1.4) return av > 1 ? null : { c: pick(['#1d1016', '#38202a', '#5a3440', '#7c4b56'], (Math.floor(u * 2) % 3 === 0 ? 0.2 : 0.75) - (v > 0 ? 0.25 : 0)), m: 0 }
  return av > 2 ? null : { c: pick(['#4a2a08', '#8a5212', '#cf8a22', '#ffc94a', '#fff0a8'], v < 0 ? 0.85 : 0.4), m: 1 }
}
const geos = new Map<Steel, BufferGeometry>()
function bladeGeo(steel: Steel): BufferGeometry {
  const have = geos.get(steel)
  if (have) return have
  const pos: number[] = [], nor: number[] = [], col: number[] = [], met: number[] = [], idx: number[] = [], c = new Color(), s = Math.SQRT1_2, D = 0.8
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N && !!dot(x, y, steel)
  const face = (v: number[][], n: number[], k: number, p: { c: RGBA; m: number }) => {
    const b = pos.length / 3
    c.setRGB(p.c[0] / 255, p.c[1] / 255, p.c[2] / 255, 'srgb')
    for (const [x, y, z] of v as [number, number, number][]) {
      // Поворот на 45°: диагональ рисунка встаёт вдоль Y.
      const a = x - N / 2, e = y - N / 2
      pos.push((a - e) * s, (a + e) * s, z)
      nor.push((n[0]! - n[1]!) * s, (n[0]! + n[1]!) * s, n[2]!)
      col.push(c.r * k, c.g * k, c.b * k)
      met.push(p.m)
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  for (let x = 0; x < N; x++)
    for (let y = 0; y < N; y++) {
      const p = dot(x, y, steel)
      if (!p) continue
      // Середина толще кромки: блик ломается на грани.
      const d = Math.abs(x - y) > 2 && (x + y) / 2 > 6.4 ? D * 0.5 : D
      face([[x, y, d], [x + 1, y, d], [x + 1, y + 1, d], [x, y + 1, d]], [0, 0, 1], 1, p)
      face([[x + 1, y, -d], [x, y, -d], [x, y + 1, -d], [x + 1, y + 1, -d]], [0, 0, -1], 1, p)
      if (!on(x + 1, y)) face([[x + 1, y, d], [x + 1, y, -d], [x + 1, y + 1, -d], [x + 1, y + 1, d]], [1, 0, 0], 0.8, p)
      if (!on(x - 1, y)) face([[x, y, -d], [x, y, d], [x, y + 1, d], [x, y + 1, -d]], [-1, 0, 0], 0.8, p)
      if (!on(x, y + 1)) face([[x, y + 1, d], [x + 1, y + 1, d], [x + 1, y + 1, -d], [x, y + 1, -d]], [0, 1, 0], 1, p)
      if (!on(x, y - 1)) face([[x, y, -d], [x + 1, y, -d], [x + 1, y, d], [x, y, d]], [0, -1, 0], 0.6, p)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setAttribute('aMet', new BufferAttribute(new Float32Array(met), 1))
  g.setIndex(idx)
  geos.set(steel, g)
  return g
}
const UP = new Vector3(0, 1, 0), FACE = new Vector3(0, 0.6, 1).normalize()
const dim = (c: RGBA): RGBA => [c[0] * 0.24, c[1] * 0.24, c[2] * 0.3, 255]

/** Живой меч: чары переливаются по клинку, как у зачарованного предмета; `heat` — накал кромки перед ударом. */
export class Blade {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uGlint: { value: 1 }, uHeat: { value: 0 }, uC: { value: new Color('#9a5cff') } }
  private readonly q = new Quaternion()
  private readonly m = new Matrix4()
  private readonly x = new Vector3()
  private readonly z = new Vector3()
  constructor(readonly steel: Steel, size: number) {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.75, envMapIntensity: 1.5 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMet; varying vec3 vB; varying float vM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position; vM = aMet;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uT, uGlint, uHeat; uniform vec3 uC; varying vec3 vB; varying float vM;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.8, roughnessFactor, vM);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vM;')
        .replace('#include <opaque_fragment>', `{ vec2 p = floor(vB.xy * 1.414) / 1.414; float a = fract((p.x * .55 + p.y * .32) * .11 - uT * .22), b = fract((p.x * -.4 + p.y * .5) * .13 + uT * .17); float g = pow(max(0., 1. - abs(a - .5) * 5.), 2.) + pow(max(0., 1. - abs(b - .5) * 6.), 2.);
outgoingLight += uC * g * uGlint * (.35 + diffuseColor.rgb); float tip = smoothstep(-6., 17., vB.y); outgoingLight += uC * uHeat * (.25 + tip * 1.6) * (.4 + diffuseColor.rgb * 1.5); }
#include <opaque_fragment>`)
    }
    withRim(m, 1.6)
    this.mesh = new Mesh(bladeGeo(steel), m)
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
    this.mesh.scale.setScalar(size / LONG)
  }
  /** Середина клинка, куда смотрит остриё, оборот вокруг лезвия. */
  aim(at: Vector3, dir: Vector3, roll = 0) {
    this.mesh.position.copy(at)
    // Плоскость клинка повёрнута к зрителю: ребром меч — палка.
    this.x.crossVectors(dir, FACE).normalize()
    this.z.crossVectors(this.x, dir)
    this.mesh.quaternion.setFromRotationMatrix(this.m.makeBasis(this.x, dir, this.z)).multiply(this.q.setFromAxisAngle(UP, roll))
  }
}

/** Трибуны: зомби, скелеты, криперы и разбойники — у всех горят глаза. Кубиков немного, зато их две сотни, и они прыгают. */
export class Crowd {
  readonly meshes: InstancedMesh[] = []
  private readonly rows: { mesh: InstancedMesh; i: number; p: Vector3; a: number; s: number }[] = []
  private readonly dummy = new Object3D()
  constructor(seats: { p: Vector3; a: number }[]) {
    const face = (pal: readonly string[], eye: string, mouth: readonly [number, number][]) => {
      const on = (x: number, y: number) => (y === 3 || y === 4) && (x === 1 || x === 2 || x === 5 || x === 6)
      const skin: Skin = (x, y, _w, _h, f) => (f === 4 && on(x, y) ? rgb(eye) : f === 4 && mouth.some(([a, b]) => a === x && b === y) ? pick(pal, 0.02) : pick(pal, 0.55 + (hash(x, y, 3) - 0.5) * 0.4 - (y > 5 ? 0.15 : 0)))
      const glow: Skin = (x, y, w, h, f) => (f === 4 && on(x, y) ? rgb(eye) : dim(skin(x, y, w, h, f)))
      return { skin, glow }
    }
    // Чуть светятся сами: в тени трибун видно, что там кто-то стоит, а не одни глаза.
    const cloth = (pal: readonly string[]): Skin => (x, y) => pick(pal, 0.5 + (hash(x >> 1, y >> 1, 5) - 0.5) * 0.5)
    const kinds = [
      { f: face(['#1f3a1c', '#355a2c', '#4b7a3c', '#66994e'], '#ffd24a', [[3, 6], [4, 6]]), body: cloth(['#0e2f3a', '#17505e', '#227084']), arms: true },
      { f: face(['#6a6a70', '#93939a', '#bcbcc2', '#e2e2e6'], '#ff7a3a', [[2, 6], [4, 6], [6, 6]]), body: cloth(['#5a5a60', '#8a8a92', '#bcbcc4']), arms: true },
      { f: face(['#1c5a1c', '#2f8a2c', '#4fb544', '#84dc72'], '#101510', [[3, 5], [4, 5], [2, 6], [3, 6], [4, 6], [5, 6], [2, 7], [5, 7]]), body: cloth(['#1c5a1c', '#2f8a2c', '#4fb544']), arms: false },
      { f: face(['#4c5a60', '#6f8288', '#93a8ae', '#b8cace'], '#ff4a4a', [[2, 6], [3, 6], [4, 6], [5, 6]]), body: cloth(['#2a1218', '#4a1c24', '#6e2a32']), arms: true },
    ]
    const parts = kinds.map((k) => {
      const s = new Sculpt().bone('b', null)
      s.box('b', [-4, 8, -4], [8, 8, 8], k.f.skin, { glow: k.f.glow }).box('b', [-4, -1, -2], [8, 9, 4], k.body, { glow: (x, y, w, h, f) => dim(k.body(x, y, w, h, f)) })
      // Руки вверх: болеют.
      if (k.arms) s.box('b', [-7.5, 6, -1], [3, 10, 3], k.f.skin, { turn: [0, 0, 0.35] }).box('b', [4.5, 6, -1], [3, 10, 3], k.f.skin, { turn: [0, 0, -0.35] })
      const made = s.build(1, { roughness: 0.9, metalness: 0, emissiveIntensity: 2.6 })
      withRim(made.mat, 0.9)
      return made.bones.b!.children[0] as Mesh
    })
    const by = seats.map((_, i) => Math.floor(hash(i, 4, 11) * 4))
    parts.forEach((p, k) => {
      const mine = seats.filter((_, i) => by[i] === k)
      const mesh = new InstancedMesh(p.geometry, p.material, Math.max(1, mine.length))
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      mine.forEach((s, i) => this.rows.push({ mesh, i, p: s.p, a: s.a, s: hash(i, k, 9) }))
      this.meshes.push(mesh)
    })
  }
  /** `t` — общий ход, `w` — частота покоя (кратна петле), `roar` — 0…1, насколько беснуются; `wave` — волна от центра. */
  update(t: number, w: number, roar: number, burst: number) {
    const d = this.dummy
    for (const r of this.rows) {
      const beat = Math.abs(Math.sin(t * w * (r.s > 0.5 ? 2 : 1) + r.s * 40)), jump = Math.max(0, Math.sin(t * (9 + r.s * 5) + r.s * 60)) * roar
      d.position.set(r.p.x, r.p.y + beat * 0.07 + jump * 0.75 + burst * (0.5 + r.s) * 1.2, r.p.z)
      d.rotation.set(-0.12 * roar - burst * 0.5, r.a + Math.sin(t * w + r.s * 30) * 0.16, Math.sin(t * w + r.s * 20) * 0.06)
      d.scale.setScalar(0.098 + r.s * 0.014)
      d.updateMatrix()
      r.mesh.setMatrixAt(r.i, d.matrix)
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true
  }
}
/** Знамя арены: багровое, золотая кайма, скрещённые мечи. */
export const flagSkin: Skin = (x, y, w, h) => {
  const e = Math.min(x, w - 1 - x), foot = h - 1 - y - Math.abs(((x / w) * 4) % 2 - 1) * 5
  if (foot < 0) return [0, 0, 0, 0]
  if (e < 1 || foot < 1) return pick(['#6a3a0a', '#b06f16', '#f0b53a', '#ffe9a0'], 0.6)
  if (e === 1 || foot < 2) return pick(PAL.cloth, 0.02)
  const cx = x - w / 2 + 0.5, cy = y - h * 0.4, d = Math.abs(Math.abs(cx) - Math.abs(cy)), far = Math.max(Math.abs(cx), Math.abs(cy))
  if (far < w * 0.32 && d < 1.4) return pick(['#8a5212', '#cf8a22', '#ffc94a', '#fff0a8'], cy < 0 ? 0.9 : 0.5)
  if (cy > w * 0.12 && cy < w * 0.22 && Math.abs(Math.abs(cx) - cy) < 3 && far < w * 0.3) return pick(['#8a5212', '#cf8a22', '#ffc94a'], 0.6)
  return pick(PAL.cloth, 0.42 + (hash(x >> 1, y >> 2, 3) - 0.5) * 0.16 - (y / h) * 0.12)
}
