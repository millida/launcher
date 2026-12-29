import { Color, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, Vector3 } from 'three'
import { voxGeometry, type Vox } from './voxels'

/**
 * Цепи, на которых висит сундук: четыре угла комнаты держат его в воздухе. Целая цепь натянута и звенит от удара,
 * порванная падает и хлещет, как верёвка. Одна отрисовка на все звенья, в кадре ничего не выделяется.
 */
const CHAINS = 4
/** Звеньев на цепь; шаг меньше звена — кольца продеты друг в друга. */
const LINKS = 20
const STEP = 3.3
/** Сколько звеньев остаётся на сундуке, когда цепь лопнула. */
const STUB = 2
const G = 190

const IRON = { hi: '#c9d0e6', a: '#8f97b3', b: '#616a88', c: '#3d4460' }
/** Кольцо 3×6: свет слева сверху, тень справа снизу. */
function link(): Vox[] {
  const out: Vox[] = []
  for (let y = 0; y < 6; y++)
    for (const x of [0, 1, 2]) {
      const cap = y === 0 || y === 5
      if (x === 1 && !cap) continue
      out.push([x, y, 0, cap ? (y ? IRON.hi : IRON.c) : x ? IRON.b : IRON.a])
    }
  return out
}

interface Chain {
  /** Где держится за стену или пол. */
  from: Vector3
  /** Угол сундука, к которому прикована, и где он сейчас. */
  hook: Vector3
  end: Vector3
  /** Долетела до сундука: 0…1. */
  k: number
  cut: boolean
  /** Сундука больше нет: обрывок ни за что не держится и падает. */
  loose: boolean
  /** Дрожь после удара и накал перед обрывом. */
  buzz: number
  heat: number
  /** Порванная: точки и где они были кадром раньше. Последние STUB точек — обрывок на сундуке. */
  at: Float32Array
  was: Float32Array
}

/** Порядок: левая нижняя, правая нижняя, левая верхняя, правая верхняя — так же и рвутся. */
const SPOTS: { from: [number, number, number]; hook: [number, number, number] }[] = [
  { from: [-47, -2, 13], hook: [-7.6, 1.6, 6] },
  { from: [47, -2, 13], hook: [7.6, 1.6, 6] },
  { from: [-46, 52, -10], hook: [-7.6, 14.2, 5] },
  { from: [46, 52, -10], hook: [7.6, 14.2, 5] },
]

const HOT = new Color('#ff7a2a')
const WHITE = new Color('#fff3d0')
const d = new Vector3()
const side = new Vector3()
const face = new Vector3()
const p = new Vector3()

export class Chains {
  readonly mesh: InstancedMesh
  readonly list: Chain[]
  private n = 0
  private readonly m: Float32Array
  private readonly c: Float32Array
  private readonly mat = new MeshBasicMaterial({ vertexColors: true })

  constructor() {
    this.mesh = new InstancedMesh(voxGeometry(link(), 0.9), this.mat, CHAINS * (LINKS + STUB + 2))
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    this.m = this.mesh.instanceMatrix.array as Float32Array
    this.c = this.mesh.instanceColor!.array as Float32Array
    this.list = SPOTS.map((s) => ({ from: new Vector3(...s.from), hook: new Vector3(...s.hook), end: new Vector3(), k: 0, cut: false, loose: false, buzz: 0, heat: 0, at: new Float32Array((LINKS + STUB) * 3), was: new Float32Array((LINKS + STUB) * 3) }))
  }

  /** Сколько ещё держат. */
  get held() {
    let n = 0
    for (const c of this.list) if (c.k >= 1 && !c.cut) n++
    return n
  }

  /** Все цепи на месте или убраны совсем. */
  reset(k = 0) {
    for (const c of this.list) (c.k = k), (c.cut = c.loose = false), (c.buzz = c.heat = 0)
  }

  /** Цепь лопается у сундука: длинный конец хлещет назад, на сундуке остаётся обрывок. */
  snap(i: number, power = 1): Vector3 {
    const c = this.list[i]!
    c.cut = true
    c.heat = 1
    const { from, end, at, was } = c
    d.subVectors(from, end)
    const len = d.length()
    d.multiplyScalar(1 / len)
    for (let j = 0; j < LINKS + STUB; j++) {
      const free = j < LINKS
      // Длинный конец считаем от стены, обрывок — от сундука.
      const u = free ? 1 - ((j + 0.5) / LINKS) * 0.84 : ((j - LINKS) * STEP) / len
      const o = j * 3
      at[o] = end.x + (from.x - end.x) * u
      at[o + 1] = end.y + (from.y - end.y) * u
      at[o + 2] = end.z + (from.z - end.z) * u
      const kick = (free ? (j / LINKS) ** 2 : 0.3) * 2.1 * power
      const wild = Math.sin(j * 2.4 + i * 1.7) * kick * 0.6
      was[o] = at[o]! - d.x * kick - wild
      was[o + 1] = at[o + 1]! - d.y * kick - Math.abs(wild) * 0.8 - kick * 0.35
      was[o + 2] = at[o + 2]! - d.z * kick - wild * 0.5
    }
    const o = (LINKS - 1) * 3
    return p.set(at[o]!, at[o + 1]!, at[o + 2]!)
  }

  /** Взрывом: всё, что ещё висит, отлетает от сундука. `gone` — разлетелся и он сам. */
  blow(power: number, gone: boolean) {
    for (const c of this.list) {
      if (c.k < 1) continue
      if (!c.cut) this.snap(this.list.indexOf(c), power)
      // Крышка откинулась — верхние скобы держаться не за что; сундука нет — падают все.
      c.loose = gone || c.hook.y > 9
      for (let j = 0; j < LINKS + STUB; j++) {
        const o = j * 3
        c.was[o]! -= Math.sign(c.at[o]!) * (0.6 + ((j * 7) % 5) * 0.2) * power
        c.was[o + 1]! -= (0.7 + ((j * 3) % 4) * 0.25) * power
      }
    }
  }

  private put(x: number, y: number, z: number, dx: number, dy: number, dz: number, odd: boolean, heat: number) {
    const i = this.n++
    d.set(dx, dy, dz).normalize()
    side.set(-d.y, d.x, 0)
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
    side.normalize()
    face.crossVectors(side, d)
    const X = odd ? face : side
    const s = odd ? -1 : 1
    const Z = odd ? side : face
    const o = i * 16
    const m = this.m
    ;(m[o] = X.x), (m[o + 1] = X.y), (m[o + 2] = X.z), (m[o + 3] = 0)
    ;(m[o + 4] = d.x), (m[o + 5] = d.y), (m[o + 6] = d.z), (m[o + 7] = 0)
    ;(m[o + 8] = Z.x * s), (m[o + 9] = Z.y * s), (m[o + 10] = Z.z * s), (m[o + 11] = 0)
    ;(m[o + 12] = x), (m[o + 13] = y), (m[o + 14] = z), (m[o + 15] = 1)
    // Железо раскаляется ступенями.
    const h = Math.ceil(Math.min(1, heat) * 4) / 4
    const hot = h > 0.8 ? WHITE : HOT
    const c = this.c
    c[i * 3] = 1 + (hot.r * 2.4 - 1) * h
    c[i * 3 + 1] = 1 + (hot.g * 2.4 - 1) * h
    c[i * 3 + 2] = 1 + (hot.b * 2.4 - 1) * h
  }

  /** Внешний свет на железе: в тишине цепи чернеют вместе с сундуком. */
  shade(k: number) {
    this.mat.color.setScalar(Math.min(1, 0.12 + k * 0.88))
  }

  /** `hook` ставит угол сундука в мир: цепь идёт за ним. */
  update(ms: number, now: number, hook: (local: Vector3, out: Vector3) => void) {
    this.n = 0
    const dt = Math.min(0.034, ms / 1000)
    for (let i = 0; i < CHAINS; i++) {
      const c = this.list[i]!
      if (c.k <= 0) continue
      hook(c.hook, c.end)
      c.buzz *= Math.exp(-dt * 5)
      if (c.cut) {
        c.heat *= Math.exp(-dt * 2.6)
        if (dt > 0) this.rope(c, dt)
        for (let j = 0; j < LINKS + STUB; j++) {
          const o = j * 3
          const free = j < LINKS
          const last = free ? j === LINKS - 1 : j === LINKS + STUB - 1
          const q = last ? o - 3 : o
          const { at } = c
          const near = free ? (j / LINKS) ** 3 : 0.8
          this.put(at[o]!, at[o + 1]!, at[o + 2]!, at[q + 3]! - at[q]!, at[q + 4]! - at[q + 1]!, at[q + 5]! - at[q + 2]!, j % 2 === 1, c.heat * near)
        }
        continue
      }
      // Целая: прямая с лёгким провисом; от удара по ней бежит волна.
      const { from, end } = c
      const len = from.distanceTo(end)
      const n = Math.min(LINKS + 2, Math.ceil(len / STEP))
      d.subVectors(end, from).multiplyScalar(1 / len)
      const dx = d.x, dy = d.y, dz = d.z
      for (let j = 0; j < n; j++) {
        // Брошенная цепь выезжает из стены целиком: первое звено впереди.
        const run = len * c.k - j * STEP
        if (run < 0) break
        const u = run / len
        const wave = Math.sin(u * Math.PI) * c.buzz * Math.sin(now * 0.045 + u * 9 + i)
        const sag = -Math.sin(u * Math.PI) * (1.1 + (1 - c.k) * 5)
        const x = from.x + dx * run - dy * wave
        const y = from.y + dy * run + dx * wave + sag
        this.put(x, y, from.z + dz * run, dx, dy, dz, j % 2 === 1, c.heat * Math.max(0, 1 - j / 6))
      }
      c.heat *= Math.exp(-dt * 3)
    }
    this.mesh.count = this.n
    this.mesh.visible = this.n > 0
    if (!this.n) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
  }

  /** Верёвка: инерция, вес и постоянная длина между звеньями. */
  private rope(c: Chain, dt: number) {
    const { at, was, from, end } = c
    const g = G * dt * dt
    for (let j = 0; j < LINKS + STUB; j++) {
      const o = j * 3
      for (let a = 0; a < 3; a++) {
        const v = (at[o + a]! - was[o + a]!) * (j < LINKS || c.loose ? 0.985 : 0.93)
        was[o + a] = at[o + a]!
        at[o + a] = at[o + a]! + v - (a === 1 ? g : 0)
      }
      if (at[o + 1]! < 0.8) {
        at[o + 1] = 0.8
        was[o] = at[o]! - (at[o]! - was[o]!) * 0.5
        was[o + 2] = at[o + 2]! - (at[o + 2]! - was[o + 2]!) * 0.5
      }
    }
    const gap = Math.min(STEP, (from.distanceTo(end) * 0.84) / LINKS + 0.5)
    for (let it = 0; it < 5; it++) {
      at[0] = from.x
      at[1] = from.y
      at[2] = from.z
      const e = LINKS * 3
      if (!c.loose) (at[e] = end.x), (at[e + 1] = end.y), (at[e + 2] = end.z)
      for (let j = 0; j < LINKS + STUB - 1; j++) {
        if (j === LINKS - 1) continue
        const a = j * 3
        const b = a + 3
        const x = at[b]! - at[a]!
        const y = at[b + 1]! - at[a + 1]!
        const z = at[b + 2]! - at[a + 2]!
        const l = Math.hypot(x, y, z) || 1
        const pull = (l - (j < LINKS ? gap : STEP)) / l
        const fix = j === 0 || (j === LINKS && !c.loose)
        const ka = fix ? 0 : 0.5
        const kb = fix ? 1 : 0.5
        at[a] = at[a]! + x * pull * ka
        at[a + 1] = at[a + 1]! + y * pull * ka
        at[a + 2] = at[a + 2]! + z * pull * ka
        at[b] = at[b]! - x * pull * kb
        at[b + 1] = at[b + 1]! - y * pull * kb
        at[b + 2] = at[b + 2]! - z * pull * kb
      }
    }
  }

  dispose() {
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.mat.dispose()
  }
}
