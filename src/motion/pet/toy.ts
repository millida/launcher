import { Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import type { SkinViewEngine } from '../../vendor/mine3d'
import { makeSword } from '../launch/props'
import type { Pose } from './rig'

/**
 * Скучно — играет с мечом: достал из-за плеча, подбросил с оборотами, поймал, подбросил выше, рубанул и убрал. Рука и меч
 * живут по одному времени: пока меч в воздухе, рука его ждёт, голова провожает.
 */
export const JUGGLE_S = 5.1
/** Полёт: когда, сколько, как высоко, сколько оборотов. */
const TOSS = [
  { at: 1, s: 0.72, high: 12, turns: 2 },
  { at: 2.15, s: 0.92, high: 17, turns: 3 },
] as const
/** Меч появляется и пропадает за плечом, где его не видно. */
const IN = [0.3, 0.42] as const
const OUT = [4.36, 4.48] as const

/** Время, правая рука вперёд, правая рука вбок. */
const ARM: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [0.34, -2.9, 0.26], [0.43, -2.9, 0.26], [0.7, -1.02, -0.16], [0.82, -1.02, -0.16],
  [0.93, -0.72, -0.14], [1.04, -1.42, -0.16], [1.3, -1.08, -0.16], [1.6, -1.22, -0.16], [1.78, -0.84, -0.14], [1.96, -1.02, -0.16],
  [2.07, -0.6, -0.12], [2.19, -1.56, -0.16], [2.5, -1.08, -0.16], [2.95, -1.26, -0.16], [3.14, -0.74, -0.14], [3.32, -1.02, -0.16],
  [3.54, -2.45, -0.3], [3.72, -0.5, 0.3], [3.92, -0.62, 0.24], [4.26, -2.9, 0.26], [4.46, -2.9, 0.26], [5, 0, 0],
]
const ss = (v: number) => {
  const x = Math.max(0, Math.min(1, v))
  return x * x * (3 - 2 * x)
}

/** Какой бросок сейчас в воздухе и какая его часть прошла. */
export function flight(t: number): { u: number; high: number; turns: number } | null {
  for (const f of TOSS) if (t > f.at && t < f.at + f.s) return { u: (t - f.at) / f.s, high: f.high, turns: f.turns }
  return null
}

export function juggle(t: number): Partial<Pose> {
  let i = 0
  while (i < ARM.length - 2 && ARM[i + 1]![0] <= t) i++
  const [t0, x0, z0] = ARM[i]!
  const [t1, x1, z1] = ARM[i + 1]!
  const e = ss((t - t0) / (t1 - t0))
  const f = flight(t)
  // Голова идёт за мечом вверх и обратно.
  const up = f ? 4 * f.u * (1 - f.u) * (f.high / 17) : 0
  const cut = ss((t - 3.58) / 0.14) * (1 - ss((t - 3.95) / 0.3))
  const wind = ss((t - 3.34) / 0.2) * (1 - ss((t - 3.56) / 0.14))
  const armed = ss((t - 0.45) / 0.25) * (1 - ss((t - 4) / 0.4))
  return {
    rx: x0 + (x1 - x0) * e, rz: z0 + (z1 - z0) * e, lx: 0.16 * armed, lz: 0.16 * armed,
    hx: 0.1 * armed - 0.62 * up, hy: -0.2 * armed, bx: -0.08 * up + 0.14 * cut, by: 0.22 * wind - 0.2 * cut, sy: 0.35 * up,
    rlx: 0.24 * cut, llx: -0.26 * cut,
  }
}

const UP = new Vector3(0, 1, 0)
const SIDE = new Vector3(1, 0, 0)
/** Меч крутится вокруг своей середины, а не вокруг рукояти. */
const MIDDLE = new Vector3(0, 7, 0)

/** Меч героя: в сцену встаёт с первой игрой, кадров вне её не тратит. */
export class Toy {
  private sword: Mesh | null = null
  private readonly engine: SkinViewEngine
  private readonly grip = new Matrix4()
  private readonly m = new Matrix4()
  private readonly at = new Vector3()
  private readonly from = new Vector3()
  private readonly q = new Quaternion()
  private readonly spin = new Quaternion()
  private readonly size = new Vector3()
  private readonly a = new Vector3()
  private readonly b = new Vector3()

  constructor(engine: SkinViewEngine) {
    this.engine = engine
    this.grip.makeRotationX(Math.PI / 2 - 0.12).setPosition(-0.6, -9, 0.4)
  }

  /** После позы кадра. `t` — время игры, null — не играет. */
  step(t: number | null): void {
    if (t === null) {
      if (this.sword) this.sword.visible = false
      return
    }
    if (!this.sword) {
      this.sword = makeSword()
      this.engine.addStageProp(this.sword)
      this.sword.castShadow = this.sword.receiveShadow = false
    }
    const sword = this.sword
    const k = ss((t - IN[0]) / (IN[1] - IN[0])) * (1 - ss((t - OUT[0]) / (OUT[1] - OUT[0])))
    sword.visible = k > 0
    if (!sword.visible) return
    const hand = this.engine.handOf('right')
    const root = sword.parent as Object3D
    hand.updateWorldMatrix(true, false)
    this.m.copy(root.matrixWorld).invert().multiply(hand.matrixWorld).multiply(this.grip).decompose(this.at, this.q, this.size)
    const f = flight(t)
    if (f) {
      this.spin.setFromAxisAngle(SIDE, -Math.PI * 2 * f.turns * f.u).premultiply(this.q)
      this.a.copy(MIDDLE).applyQuaternion(this.q)
      this.b.copy(MIDDLE).applyQuaternion(this.spin)
      const e = f.u
      this.at.lerpVectors(this.from, this.at, e).addScaledVector(UP, 4 * f.high * e * (1 - e)).add(this.a).sub(this.b)
      this.q.copy(this.spin)
    } else this.from.copy(this.at)
    sword.position.copy(this.at)
    sword.quaternion.copy(this.q)
    sword.scale.copy(this.size).multiplyScalar(k)
  }
}
