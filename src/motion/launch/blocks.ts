import { Quaternion, Vector3 } from 'three'
import { BLOCK, FRAMED_S } from './steps'

/**
 * Четырнадцать блоков рамки как тела: слетаются с разных сторон, бьются в место и отскакивают, толкают соседей;
 * велено разобрать — падают, расталкивают друг друга и лежат. Только счёт: рисует portal.ts.
 */

/** Сперва порог, потом стойки парами, перемычка — последней: она замыкает рамку. */
export const PLACES: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [2, 0], [0, 0], [3, 0],
  [0, 1], [3, 1], [3, 2], [0, 2], [0, 3], [3, 3],
  [0, 4], [3, 4], [1, 4], [2, 4],
]
export const BLOCKS = PLACES.length

const FIRST_HIT = 0.34
const HALF = BLOCK / 2
const GRAVITY = 175
/** Пружина, на которой блок сидит в рамке: частая и с коротким отскоком. */
const STIFF = 1100
const DAMP = 27
const LIES_S = 1.15
const DUST_S = 0.35

export interface Body {
  home: Vector3
  at: Vector3
  turn: Quaternion
  size: number
  /** Жар удара: 1 — только что ударил, гаснет. */
  heat: number
  mode: 'wait' | 'fly' | 'set' | 'fall' | 'gone'
  /** Откуда летит, когда вылетел и когда ударит. */
  from: Vector3
  spin: Vector3
  whirl: number
  out: number
  hit: number
  off: Vector3
  vel: Vector3
  tilt: Vector3
  roll: Vector3
  /** Лёг на пол: доворачивается на ближайшую грань. */
  rests: boolean
}

export interface Hit {
  at: Vector3
  /** 1 — обычный блок, больше — перемычка, меньше — упал на пол. */
  force: number
  /** Куда летел, единичный. */
  dir: Vector3
}

const E = new Vector3()
const Q = new Quaternion()
const V = new Vector3()

/** Постоянный «случай»: сборка одинаково красива каждый раз. */
export const chance = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7 + 74.7) * 43758.5453
  return v - Math.floor(v)
}

const fresh = (i: number): Body => {
  const [x, y] = PLACES[i]!
  const home = new Vector3((x - 1.5) * BLOCK, (y + 0.5) * BLOCK, 0)
  return { home, at: home.clone(), turn: new Quaternion(), size: 0, heat: 0, mode: 'gone', from: new Vector3(), spin: new Vector3(1, 0, 0), whirl: 0, out: 0, hit: 0, off: new Vector3(), vel: new Vector3(), tilt: new Vector3(), roll: new Vector3(), rests: false }
}

export class Frame {
  readonly bodies = PLACES.map((_, i) => fresh(i))
  private t = 0
  private falling = -1
  /** Удары этого кадра: по ним летит пыль. */
  readonly hits: Hit[] = []

  get standing() {
    return this.falling < 0 && this.bodies.every((b) => b.mode === 'set')
  }
  get empty() {
    return this.bodies.every((b) => b.mode === 'gone')
  }

  /** Собрать. Рамка ещё падает — блоки поднимаются оттуда, где они сейчас. */
  raise(): void {
    this.t = 0
    this.falling = -1
    this.bodies.forEach((b, i) => {
      b.hit = FIRST_HIT + (FRAMED_S - 0.04 - FIRST_HIT) * Math.pow(i / (BLOCKS - 1), 0.92)
      b.out = Math.max(0, b.hit - (0.4 + 0.1 * chance(i, 1)))
      const lying = b.mode === 'fall' || b.mode === 'set'
      if (lying) b.from.copy(b.at).sub(b.home)
      else {
        // Слева — слева, справа — справа; каждый третий проносится мимо игрока.
        const side = b.home.x < 0 ? -1 : 1
        const near = i % 3 === 1
        b.from.set(side * (26 + 26 * chance(i, 2)), -6 + 40 * chance(i, 3), near ? 44 + 14 * chance(i, 4) : -26 + 40 * chance(i, 5))
        b.size = 0
      }
      b.spin.set(chance(i, 6) - 0.5, chance(i, 7) - 0.5, chance(i, 8) - 0.5).normalize()
      b.whirl = (2.6 + 3.4 * chance(i, 9)) * (i % 2 ? 1 : -1)
      b.mode = 'wait'
      b.heat = 0
      b.rests = false
    })
  }

  /** Осыпаться: летящие падают с той скоростью, с какой летели. */
  drop(): void {
    if (this.falling >= 0) return
    this.falling = 0
    this.bodies.forEach((b, i) => {
      if (b.mode === 'gone') return
      if (b.mode === 'wait' && b.size === 0) return void (b.mode = 'gone')
      if (b.mode !== 'fly') b.vel.set(0, 0, 0)
      const high = b.home.y / (BLOCK * 5)
      b.vel.x += (Math.sign(b.home.x) * 5 + (chance(i, 11) - 0.5) * 26) * (0.35 + high)
      b.vel.y += 10 * chance(i, 12)
      b.vel.z += (chance(i, 13) - 0.35) * 30 * (0.3 + high)
      b.roll.set(chance(i, 14) - 0.5, chance(i, 15) - 0.5, chance(i, 16) - 0.5).multiplyScalar(9 * (0.3 + high))
      b.mode = 'fall'
      b.rests = false
    })
  }

  clear(): void {
    this.falling = -1
    for (const b of this.bodies) {
      b.mode = 'gone'
      b.size = 0
    }
  }

  step(dt: number): void {
    this.hits.length = 0
    this.t += dt
    if (this.falling >= 0) this.falling += dt
    const steps = Math.max(1, Math.ceil(dt / 0.009))
    for (let n = 0; n < steps; n++) this.sub(dt / steps, this.t - dt + (dt * (n + 1)) / steps)
    for (const b of this.bodies) b.heat *= Math.exp(-dt * 5.5)
  }

  private sub(dt: number, t: number): void {
    this.bodies.forEach((b, i) => {
      if (b.mode === 'wait' && t >= b.out) b.mode = 'fly'
      if (b.mode === 'fly') this.fly(b, i, t, dt)
      else if (b.mode === 'set') this.sit(b, dt)
      else if (b.mode === 'fall') this.tumble(b, dt)
    })
    if (this.falling >= 0) this.jostle()
  }

  private fly(b: Body, i: number, t: number, dt: number): void {
    const u = Math.min(1, (t - b.out) / (b.hit - b.out))
    // Рамка тянет блок к себе: чем ближе, тем быстрее.
    const left = 1 - Math.pow(u, 2.3)
    const swirl = left * 0.9 * (i % 2 ? 1 : -1)
    V.copy(b.from).multiplyScalar(left)
    const x = V.x * Math.cos(swirl) - V.z * Math.sin(swirl)
    V.set(x, V.y + 5 * Math.sin(Math.PI * u), V.x * Math.sin(swirl) + V.z * Math.cos(swirl)).add(b.home)
    b.vel.copy(V).sub(b.at).divideScalar(dt)
    b.at.copy(V)
    b.size = Math.max(b.size, Math.min(1, u / 0.3))
    b.turn.setFromAxisAngle(b.spin, b.whirl * (1 - Math.pow(u, 1.7)))
    if (u < 1) return
    const dir = b.vel.clone().normalize()
    const last = i === BLOCKS - 1
    b.mode = 'set'
    b.heat = last ? 1.6 : 1
    b.off.set(0, 0, 0)
    b.vel.copy(dir).multiplyScalar(44)
    b.tilt.set(0, 0, 0)
    b.roll.copy(b.spin).multiplyScalar(b.whirl * 0.55)
    this.hits.push({ at: b.home.clone(), force: last ? 2 : 1, dir })
    for (const o of this.bodies) {
      if (o === b || o.mode !== 'set') continue
      const far = o.home.distanceTo(b.home) / BLOCK
      const push = last ? 20 / (0.6 + 0.4 * far) : far < 1.6 ? 21 : far < 2.6 ? 7 : 0
      o.vel.addScaledVector(dir, push)
      o.roll.addScaledVector(b.spin, push * 0.03)
    }
  }

  private sit(b: Body, dt: number): void {
    b.vel.addScaledVector(b.off, -STIFF * dt).multiplyScalar(Math.max(0, 1 - DAMP * dt))
    b.off.addScaledVector(b.vel, dt)
    b.roll.addScaledVector(b.tilt, -STIFF * dt).multiplyScalar(Math.max(0, 1 - DAMP * dt))
    b.tilt.addScaledVector(b.roll, dt)
    b.at.copy(b.home).add(b.off)
    const a = b.tilt.length()
    if (a > 1e-5) b.turn.setFromAxisAngle(E.copy(b.tilt).divideScalar(a), a)
    else b.turn.identity()
    b.size = 1
  }

  private tumble(b: Body, dt: number): void {
    b.vel.y -= GRAVITY * dt
    b.at.addScaledVector(b.vel, dt)
    const a = b.roll.length() * dt
    if (a > 1e-6) b.turn.premultiply(Q.setFromAxisAngle(E.copy(b.roll).normalize(), a)).normalize()
    // Насколько низко свисает угол повёрнутого куба.
    let low = 0
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) low += Math.abs(V.set(axis[0], axis[1], axis[2]).applyQuaternion(b.turn).y)
    const reach = HALF * low
    if (b.at.y < reach) {
      const speed = -b.vel.y
      b.at.y = reach
      if (speed > 34) this.hits.push({ at: b.at.clone(), force: Math.min(0.8, speed / 130), dir: new Vector3(0, -1, 0) })
      b.vel.y = speed > 16 ? speed * 0.3 : 0
      b.vel.x *= 0.62
      b.vel.z *= 0.62
      b.roll.multiplyScalar(0.45)
      b.rests = true
    }
    if (b.rests && Math.abs(b.vel.y) < 20) b.turn.slerp(flat(b.turn, Q), 1 - Math.exp(-13 * dt))
    const f = Math.max(0, (this.falling - LIES_S) / DUST_S)
    b.size = Math.min(b.size, Math.max(0, 1 - f * f))
    if (b.size <= 0.01) {
      b.mode = 'gone'
      b.size = 0
    }
  }

  /** Блоки не проходят друг сквозь друга: ближе своей ширины — расходятся. */
  private jostle(): void {
    for (let i = 0; i < BLOCKS; i++) {
      const a = this.bodies[i]!
      if (a.mode !== 'fall') continue
      for (let j = i + 1; j < BLOCKS; j++) {
        const b = this.bodies[j]!
        if (b.mode !== 'fall') continue
        V.copy(b.at).sub(a.at)
        const d = V.length()
        if (d >= BLOCK * 0.98 || d < 1e-4) continue
        V.multiplyScalar((BLOCK * 0.98 - d) / d / 2)
        a.at.sub(V)
        b.at.add(V)
        const rush = E.copy(b.vel).sub(a.vel).dot(V.normalize())
        if (rush >= 0) continue
        a.vel.addScaledVector(V, rush * 0.6)
        b.vel.addScaledVector(V, -rush * 0.6)
      }
    }
  }
}

/** Ближайшее положение, в котором куб стоит на грани. */
function flat(q: Quaternion, out: Quaternion): Quaternion {
  const up = new Vector3(0, 1, 0)
  let best = -1
  const face = new Vector3()
  for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as const) {
    E.set(a[0], a[1], a[2]).applyQuaternion(q)
    if (E.y > best) {
      best = E.y
      face.copy(E)
    }
  }
  return out.setFromUnitVectors(face, up).multiply(q)
}
