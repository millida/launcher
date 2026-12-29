import { Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Euler, Vector3, type BufferGeometry } from 'three'

/**
 * Горсть монет: осколки или рубины сыплются сверху вокруг героя, стукаются о землю и ложатся. Малый приз не ждёт целого ролика
 * (владелец 25.12.2026): начинается со взрыва, всё лежит через полторы секунды. Движение посчитано заранее, без физики в кадре.
 */
const G = 13
/** Сыплются столько секунд, потом последняя падает. */
const SPILL_S = 0.75
/** После первого удара подскакивает, на вторую четверть ниже. */
const BOUNCE = [0.36, 0.14]

/** Сколько монет видно за числом: пять осколков — пять штук, тысяча — полная горсть. */
export const piecesOf = (amount: number): number => (amount <= 8 ? Math.max(1, Math.round(amount)) : Math.min(46, Math.round(8 + Math.sqrt(amount - 8) * 1.7)))

export interface Piece {
  /** Когда полетела, с. */
  at: number
  x: number
  z: number
  /** Откуда падает и где лежит, по высоте. */
  from: number
  rest: number
  /** Поворот на земле и сколько оборотов до неё. */
  yaw: number
  turns: number
  /** Плашмя или прислонилась ребром. */
  lean: number
}
/** Места монет: кольцом вокруг ног, не под самим героем и не ближе роста монеты друг к другу, пока есть где. */
export function plan(n: number, size: number, random = Math.random): Piece[] {
  const out: Piece[] = []
  for (let i = 0; i < n; i++) {
    let x = 0, z = 0, on = 0
    for (let k = 0; k < 24; k++) {
      const a = random() * Math.PI * 2, r = 0.55 + Math.sqrt(random()) * (0.6 + n * 0.022)
      x = Math.cos(a) * r * 1.25
      z = Math.sin(a) * r * 0.8 + 0.15
      on = out.filter((p) => Math.hypot(p.x - x, p.z - z) < size * 0.72).length
      if (!on) break
    }
    out.push({ at: (i / Math.max(1, n - 1)) * SPILL_S * Math.min(1, n / 10) + random() * 0.05, x, z, from: 3.4 + random() * 1.2, rest: size * (0.06 + on * 0.11), yaw: random() * Math.PI * 2, turns: 1 + random() * 1.5, lean: on ? (random() - 0.5) * 0.7 : 0 })
  }
  return out
}
/** Высота монеты над местом, где она ляжет, через `t` секунд после старта; 0 — лежит. */
export function heightAt(p: Piece, t: number): number {
  const h = p.from - p.rest, fall = Math.sqrt((2 * h) / G)
  if (t <= 0) return h
  if (t < fall) return h - (G * t * t) / 2
  t -= fall
  for (const b of BOUNCE) {
    const v = Math.sqrt(2 * G * b), long = (2 * v) / G
    if (t < long) return v * t - (G * t * t) / 2
    t -= long
  }
  return 0
}
/** Когда легла последняя, с. */
export const settled = (list: Piece[]): number => Math.max(0, ...list.map((p) => p.at + Math.sqrt((2 * (p.from - p.rest)) / G) + BOUNCE.reduce((s, b) => s + (2 * Math.sqrt(2 * G * b)) / G, 0)))

/** `geometry` — монета из кубиков с цветом в вершинах, лицом к зрителю, высотой в единицу. `ground` — где земля относительно середины героя. */
export class Pour {
  readonly root = new Group()
  private readonly mesh: InstancedMesh
  private readonly list: Piece[]
  private t = -1
  private readonly m = new Matrix4()
  private readonly q = new Quaternion()
  private readonly e = new Euler()
  private readonly v = new Vector3()
  private readonly s = new Vector3()
  /** Монета коснулась земли: номер по порядку падений — для звука. */
  onLand?: (n: number, of: number) => void
  private landed = 0
  private readonly hits: number[]
  constructor(geometry: BufferGeometry, amount: number, private readonly size = 0.5, private readonly ground = -1.5, random = Math.random, glow = '#ffffff') {
    this.list = plan(piecesOf(amount), size, random)
    this.hits = this.list.map((p) => p.at + Math.sqrt((2 * (p.from - p.rest)) / G)).sort((a, b) => a - b)
    this.mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ vertexColors: true, emissive: glow, emissiveIntensity: 0.4 }), this.list.length)
    this.mesh.frustumCulled = false
    this.root.add(this.mesh)
    this.place()
  }
  start() {
    if (this.t < 0) this.t = 0
  }
  update(dt: number) {
    if (this.t < 0 || this.t > 4) return
    this.t += dt
    while (this.landed < this.hits.length && this.hits[this.landed]! <= this.t) this.landed++, this.onLand?.(this.landed - 1, this.hits.length)
    this.place()
  }
  private place() {
    this.list.forEach((p, i) => {
      const t = this.t - p.at, h = heightAt(p, t), fall = Math.sqrt((2 * (p.from - p.rest)) / G), k = Math.min(1, Math.max(0, t / (fall + 0.42)))
      // Летит кувыркаясь, на землю ложится плашмя.
      const down = 1 - (1 - k) ** 3
      this.e.set(-Math.PI / 2 * down + (1 - down) * p.turns * 6, p.yaw + (1 - down) * p.turns * 4, p.lean * down, 'YXZ')
      this.m.compose(this.v.set(p.x, this.ground + p.rest + h, p.z), this.q.setFromEuler(this.e), this.s.setScalar(t > 0 ? this.size : 1e-4))
      this.mesh.setMatrixAt(i, this.m)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as MeshLambertMaterial).dispose()
    this.mesh.dispose()
  }
}
