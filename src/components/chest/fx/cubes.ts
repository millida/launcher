import { BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, Material, Vector3 } from 'three'

/** Матрица кубика прямо в буфер: поворот Y·X·Z, без временных объектов — в кадре ничего не выделяется. */
export function writeBox(m: Float32Array, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx: number, ry: number, rz: number) {
  const o = i * 16
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz)
  m[o] = (c * e + d * b * f) * sx
  m[o + 1] = a * f * sx
  m[o + 2] = (c * b * f - d * e) * sx
  m[o + 3] = 0
  m[o + 4] = (d * b * e - c * f) * sy
  m[o + 5] = a * e * sy
  m[o + 6] = (d * f + c * b * e) * sy
  m[o + 7] = 0
  m[o + 8] = d * a * sz
  m[o + 9] = -b * sz
  m[o + 10] = c * a * sz
  m[o + 11] = 0
  m[o + 12] = x
  m[o + 13] = y
  m[o + 14] = z
  m[o + 15] = 1
}

/** То же для летящего кубика: сначала вертится вокруг себя, потом наклон к зрителю. */
function writeSpin(m: Float32Array, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx: number, ry: number) {
  const o = i * 16
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry)
  m[o] = c * sx
  m[o + 1] = b * d * sx
  m[o + 2] = -a * d * sx
  m[o + 3] = m[o + 4] = 0
  m[o + 5] = a * sy
  m[o + 6] = b * sy
  m[o + 7] = 0
  m[o + 8] = d * sz
  m[o + 9] = -b * c * sz
  m[o + 10] = a * c * sz
  m[o + 11] = 0
  m[o + 12] = x
  m[o + 13] = y
  m[o + 14] = z
  m[o + 15] = 1
}

/**
 * Живые детали темы (огонь, щупальца, глаза, кристаллы): всё из кубиков, одна отрисовка на все.
 * Тема каждый кадр ставит их заново: begin → box… → end.
 */
export class Props {
  readonly mesh: InstancedMesh
  private n = 0
  private readonly m: Float32Array
  private readonly c: Float32Array

  constructor(
    private readonly max: number,
    private readonly geo: BufferGeometry,
    mat: Material,
  ) {
    this.mesh = new InstancedMesh(geo, mat, max)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    this.m = this.mesh.instanceMatrix.array as Float32Array
    this.c = this.mesh.instanceColor!.array as Float32Array
  }

  begin() {
    this.n = 0
  }

  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Color, ry = 0, rz = 0, rx = 0) {
    if (this.n >= this.max || sx <= 0.01 || sy <= 0.01) return
    const i = this.n++
    writeBox(this.m, i, x, y, z, sx, sy, sz, rx, ry, rz)
    this.c[i * 3] = c.r
    this.c[i * 3 + 1] = c.g
    this.c[i * 3 + 2] = c.b
  }

  end() {
    this.mesh.count = this.n
    this.mesh.visible = this.n > 0
    if (!this.n) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
  }

  dispose() {
    this.mesh.dispose()
    this.geo.dispose()
  }
}

/** Рой кубиков или камней: полёт, отскок от пола, притяжение к точке. Одна отрисовка на весь рой. */
interface Bit {
  on: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  g: number
  /** Сопротивление воздуха: пух и пепел быстро теряют разгон. */
  drag: number
  /** Закрутка вокруг сундука, рад/с. */
  swirl: number
  size: number
  spin: number
  r: number
  gr: number
  b: number
  fx: number
  fy: number
  fz: number
  life: number
  max: number
  /** Остаётся лежать на полу. */
  stay: boolean
  /** Вертится только вокруг себя: камень не заваливается вниз площадкой. */
  upright: boolean
  /** Летит в точку: откуда, куда, доля пути. */
  to: Vector3 | null
  from: Vector3
  hit: (() => void) | null
}

export interface Emit {
  n: number
  at: Vector3
  /** Разброс места вылета. */
  around?: number
  /** Разброс по высоте. */
  tall?: number
  /** Скорость вбок и вверх, единиц в секунду. */
  side?: number
  up?: number
  g?: number
  size?: [number, number]
  life?: [number, number]
  colors: Color[]
  stay?: boolean
  upright?: boolean
  drag?: number
  swirl?: number
  /** Добавка скорости к зрителю: угли в экран. */
  fore?: number
  /** Пластинка, а не кубик: перо, лоскут, снег — доли по осям. */
  flat?: [number, number, number]
}

export class Swarm {
  readonly mesh: InstancedMesh
  /** Доля кубиков вспышки: на слабом ПК половина. Лежащие на полу камни считает сумма, их не трогаем. */
  thin = 1
  private bits: Bit[]
  private next = 0
  private alive = 0
  private readonly m: Float32Array
  private readonly c: Float32Array

  constructor(
    private readonly geo: BufferGeometry,
    private readonly mat: Material,
    max: number,
    private readonly rnd: () => number,
    /** Кубик лежит на полу своей стороной; у камня радиус больше половины. */
    private readonly foot = 0.5,
  ) {
    this.mesh = new InstancedMesh(geo, mat, max)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.bits = Array.from({ length: max }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, swirl: 0, size: 0, spin: 0, r: 1, gr: 1, b: 1, fx: 1, fy: 1, fz: 1, life: 0, max: 1, stay: false, upright: false, to: null, from: new Vector3(), hit: null }))
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage)
    this.m = this.mesh.instanceMatrix.array as Float32Array
    this.c = this.mesh.instanceColor!.array as Float32Array
    this.mesh.visible = false
  }

  private take(color: Color): Bit {
    const i = this.next
    this.next = (this.next + 1) % this.bits.length
    this.mesh.visible = true
    const b = this.bits[i]!
    // Место занято ещё летящим к цели кубиком: его цель всё равно срабатывает.
    if (b.on && b.hit) b.hit()
    b.on = true
    b.to = null
    b.hit = null
    b.stay = b.upright = false
    b.r = color.r
    b.gr = color.g
    b.b = color.b
    b.drag = b.swirl = 0
    b.fx = b.fy = b.fz = 1
    return b
  }

  emit(e: Emit) {
    const r = this.rnd
    const [s0, s1] = e.size ?? [0.7, 1.6]
    const [l0, l1] = e.life ?? [700, 1300]
    const n = e.stay ? e.n : Math.ceil(e.n * this.thin)
    for (let i = 0; i < n; i++) {
      const b = this.take(e.colors[Math.floor(r() * e.colors.length)]!)
      const a = r() * Math.PI * 2
      const near = r() * (e.around ?? 4)
      const side = (e.side ?? 30) * (0.35 + r() * 0.65)
      b.x = e.at.x + Math.cos(a) * near
      b.z = e.at.z + Math.sin(a) * near
      b.y = e.at.y + (r() - 0.5) * (e.tall ?? 0)
      b.vx = Math.cos(a) * side
      // К зрителю — вдвое тише: кубик не должен закрыть вещь.
      b.vz = Math.sin(a) * side * (a < Math.PI ? 0.4 : 1) + (e.fore ?? 0) * (0.6 + r() * 0.4)
      b.vy = (e.up ?? 60) * (0.55 + r() * 0.45)
      b.g = e.g ?? 150
      b.size = s0 + r() * (s1 - s0)
      b.spin = (r() - 0.5) * 12
      b.max = b.life = l0 + r() * (l1 - l0)
      b.stay = !!e.stay
      b.upright = !!e.upright
      b.drag = e.drag ?? 0
      b.swirl = e.swirl ?? 0
      if (e.flat) (b.fx = e.flat[0]), (b.fy = e.flat[1]), (b.fz = e.flat[2])
    }
  }

  /** Один кубик в точном месте: предмет рассыпается ровно по своей форме. */
  one(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: Color, g = 0, drag = 0, swirl = 0, spin = 0) {
    const b = this.take(color)
    b.x = x
    b.y = y
    b.z = z
    b.vx = vx
    b.vy = vy
    b.vz = vz
    b.g = g
    b.drag = drag
    b.swirl = swirl
    b.size = size
    b.spin = spin
    b.max = b.life = life
  }

  /** Кубик по дуге в точку: сбор в сундук перед взрывом, фрагмент к вещи. */
  send(from: Vector3, to: Vector3, ms: number, size: number, color: Color, hit?: () => void) {
    const b = this.take(color)
    b.from.copy(from)
    b.to = to.clone()
    b.size = size
    b.spin = 6
    b.max = b.life = ms
    b.hit = hit ?? null
  }

  /** Убрать всё, что лежит. */
  sweep() {
    for (const b of this.bits) if (b.on && b.stay) (b.stay = false), (b.max = b.life = 260)
  }

  update(ms: number, now: number) {
    if (!this.mesh.visible) return
    const dt = ms / 1000
    this.alive = 0
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i]!
      let k = 0
      if (b.on) {
        if (!b.stay || b.to) b.life -= ms
        if (b.to) {
          const p = Math.min(1, 1 - b.life / b.max)
          const e = p * p
          b.x = b.from.x + (b.to.x - b.from.x) * e
          b.y = b.from.y + (b.to.y - b.from.y) * e + Math.sin(p * Math.PI) * 7
          b.z = b.from.z + (b.to.z - b.from.z) * e
          k = 1
          if (p >= 1) {
            b.on = false
            b.hit?.()
            b.hit = null
          }
        } else {
          b.vy -= b.g * dt
          if (b.drag) {
            const q = Math.max(0, 1 - b.drag * dt)
            b.vx *= q
            b.vy *= q
            b.vz *= q
          }
          if (b.swirl) {
            const q = b.swirl * dt
            const x = b.x - b.z * q
            b.z += b.x * q
            b.x = x
          }
          b.x += b.vx * dt
          b.y += b.vy * dt
          b.z += b.vz * dt
          const floor = b.size * this.foot
          if (b.y < floor && b.vy < 0 && b.g > 0) {
            b.y = floor
            b.vy *= -0.38
            b.vx *= 0.55
            b.vz *= 0.55
            b.spin *= 0.4
            if (Math.abs(b.vy) < 9) (b.vy = 0), (b.vx = 0), (b.vz = 0), (b.spin = 0)
          }
          // Уменьшается ступенями, а не тает.
          k = b.stay ? 1 : Math.min(1, Math.ceil((b.life / b.max) * 5) / 4)
          if (b.life <= 0) b.on = false
        }
      }
      if (!b.on) continue
      const turn = b.spin ? (now / 1000) * b.spin : 0
      const n = this.alive++
      const z = b.size * k
      writeSpin(this.m, n, b.x, b.y, b.z, z * b.fx, z * b.fy, z * b.fz, b.upright ? 0.35 : turn, b.upright ? turn + i : turn * 0.7 + i)
      this.c[n * 3] = b.r
      this.c[n * 3 + 1] = b.gr
      this.c[n * 3 + 2] = b.b
    }
    this.mesh.count = this.alive
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
    if (!this.alive) this.mesh.visible = false
  }

  dispose() {
    this.mesh.dispose()
    this.geo.dispose()
    this.mat.dispose()
  }
}
