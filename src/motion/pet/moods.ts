import { blend, calm, type Pose } from './rig'
import type { Mood } from './interest'

/** Поза, в которой герой держится, пока его что-то зовёт. `side`: 1 — зовёт справа от игрока, там левая рука героя. */
function pose(mood: Mood, side: number, t: number): Partial<Pose> {
  if (mood === 'see') return {}
  if (mood === 'ready') {
    // Стартовая стойка: подался вперёд, пружинит на ногах.
    const beat = Math.sin(t * 8.5)
    return { bx: 0.3 + beat * 0.015, hx: -0.2, rx: 0.62 + beat * 0.06, rz: -0.2, lx: -0.78 - beat * 0.06, lz: 0.16, rlx: 0.3, llx: -0.32, sy: Math.max(0, beat) * 0.45 }
  }
  const reach = -0.95 + Math.sin(t * 3.1) * 0.09
  const lean: Partial<Pose> = { bx: 0.09, bz: -side * 0.1, by: side * 0.12, hz: -side * 0.09, sy: 0.25 + Math.sin(t * 3.1) * 0.12, sx: side * 0.5 }
  return side >= 0 ? { ...lean, lx: reach, lz: 0.22, rx: 0.12, rlx: 0.1 } : { ...lean, rx: reach, rz: -0.22, lx: 0.12, llx: 0.1 }
}

/** Настроение приходит и уходит плавно; сменилось — новая поза вырастает из той, что есть. */
export class Moods {
  private readonly now = calm()
  private readonly from = calm()
  private mood: Mood | null = null
  private side = 0
  private t = 0
  private k = 1

  step(dt: number, mood: Mood | null, side: number): Pose {
    if (mood !== this.mood || (mood === 'want' && side !== this.side)) {
      Object.assign(this.from, this.now)
      this.mood = mood
      this.side = side
      this.k = 0
      this.t = 0
    }
    this.t += dt
    this.k = Math.min(1, this.k + dt / (mood ? 0.26 : 0.42))
    // Входит с маленьким перелётом, выходит ровно.
    const u = this.k
    const e = mood ? 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2 : u * u * (3 - 2 * u)
    return blend(this.now, this.from, mood ? pose(mood, side, this.t) : {}, e)
  }
}
