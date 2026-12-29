import { BORED, CLIPS, type ClipId } from './clips'
import { blend, calm, type Pose } from './rig'

const IN_S = 0.16
const OUT_S = 0.34
/** Скука приходит не раньше и не позже. */
const BORED_S: readonly [number, number] = [11, 22]
/** Столько последних сценок не повторяем. */
const FRESH = 4
/** Тычки: столько подряд за это время — рассердился. */
const POKES = 4
const POKE_S = 4.5
const OUCH: readonly ClipId[] = ['ouch', 'ouchLeft', 'ouchBelly']

/** Очередь чувств: что герой показывает сейчас. Важнее всего то, что с ним делают; скука — когда не делают ничего. */
export class Feelings {
  /** Отвернулся и дуется: повернуть фигуру спиной. */
  sulking = false
  private readonly random: () => number
  private readonly out = calm()
  private readonly from = calm()
  private playing: { id: ClipId; t: number; loop: boolean } | null = null
  private queue: ClipId[] = []
  private leaving = 1
  private quiet = 0
  private bored: number
  private recent: ClipId[] = []
  private pokes: number[] = []
  private clock = 0
  private stroked = -9

  constructor(random = Math.random) {
    this.random = random
    this.bored = this.wait()
  }

  get now(): ClipId | null {
    return this.playing?.id ?? null
  }
  get eyes(): number {
    return this.out.eyes
  }
  /** Сколько идёт эта сценка. */
  at(id: ClipId): number | null {
    return this.playing?.id === id ? this.playing.t : null
  }
  /** Ещё показывает или возвращается в стойку. */
  get busy(): boolean {
    return !!this.playing || this.leaving < 1
  }

  private wait(): number {
    return BORED_S[0] + (BORED_S[1] - BORED_S[0]) * this.random()
  }

  /** Показать сценки одну за другой; то, что шло, прерывается. */
  play(...ids: ClipId[]): void {
    this.queue = ids.slice(1)
    this.start(ids[0]!)
  }

  private start(id: ClipId): void {
    Object.assign(this.from, this.out)
    this.playing = { id, t: 0, loop: id === 'pleased' }
    this.leaving = 0
    this.quiet = 0
  }

  /** Скучно: чем-нибудь себя занять, но не тем, чем недавно. */
  fuss(armed: boolean): void {
    this.play(this.pick(armed ? BORED : BORED.filter((id) => id !== 'juggle')))
  }

  /** Ткнули. Раз — ойкнул, много раз — обиделся, отвернулся и потом мирится. */
  poke(): void {
    if (this.sulking || this.playing?.id === 'angry') return
    this.pokes = this.pokes.filter((t) => this.clock - t < POKE_S)
    this.pokes.push(this.clock)
    if (this.pokes.length >= POKES) {
      this.pokes = []
      return this.play('angry', 'sulk', 'forgive')
    }
    this.play(this.pick(OUCH, 1))
  }

  /** Гладят: длится, пока зовут каждый кадр. */
  stroke(): void {
    if (this.sulking) return
    this.stroked = this.clock
    if (this.playing?.id !== 'pleased') this.play('pleased')
  }

  stop(): void {
    this.queue = []
    if (this.playing) this.finish()
    this.sulking = false
  }

  /** Сразу в стойку: кадров больше не будет. */
  reset(): void {
    this.stop()
    Object.assign(this.out, calm())
    Object.assign(this.from, this.out)
    this.leaving = 1
  }

  private pick(from: readonly ClipId[], fresh = FRESH): ClipId {
    const last = this.recent.slice(-fresh)
    const left = from.filter((id) => !last.includes(id))
    const id = left[Math.floor(this.random() * left.length)] ?? from[0]!
    this.recent = [...this.recent, id].slice(-FRESH)
    return id
  }

  private finish(): void {
    Object.assign(this.from, this.out)
    this.playing = null
    this.leaving = 0
    this.bored = this.wait()
  }

  /** `base` — поза настроения под сценкой; `free` — герой свободен; `idle` — его ничто не зовёт; `armed` — рука пуста, меч взять можно. */
  step(dt: number, base: Pose, free: boolean, idle: boolean, armed = true): Pose {
    this.clock += dt
    if (!free) {
      // Эмоция, кручение или сцена запуска главнее любого чувства.
      if (this.playing) this.finish()
      this.queue = []
      this.sulking = false
      this.quiet = 0
    }
    const p = this.playing
    if (p) {
      p.t += dt
      const clip = CLIPS[p.id]
      if (p.loop && this.clock - this.stroked > 0.45) this.finish()
      else if (!p.loop && p.t >= clip.s) {
        const next = this.queue.shift()
        if (next) this.start(next)
        else this.finish()
      }
    } else {
      this.quiet = idle && free ? this.quiet + dt : 0
      if (this.quiet > this.bored) this.fuss(armed)
    }
    const at = this.playing
    this.sulking = at?.id === 'sulk' || (at?.id === 'angry' && at.t > 1.1)
    this.leaving = Math.min(1, this.leaving + dt / (at ? IN_S : OUT_S))
    const e = this.leaving * this.leaving * (3 - 2 * this.leaving)
    if (at) {
      const clip = CLIPS[at.id]
      return blend(this.out, this.from, { ...clip.pose(at.t), eyes: clip.eyes }, e)
    }
    blend(this.out, this.from, base, e)
    this.out.eyes = base.eyes + (this.from.eyes - base.eyes) * (1 - e)
    return this.out
  }
}
