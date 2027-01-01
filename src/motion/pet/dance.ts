import { blend, calm, type Pose } from './rig'
import { tempoOf, type Beat } from './tempo'

/** Что играет сейчас: дорожка, её секунда и, если названы, удары. */
export interface Playing {
  src: string
  at: number
  beat?: Beat
}

const { sin, cos, abs, floor, max, PI } = Math
/** Удар: резко вниз, мягко вверх. `f` — доля удара 0…1. */
const hit = (f: number) => (1 - f) ** 2.2
const headHit = (f: number) => {
  const attack = max(0, (f - 0.8) / 0.2)
  const decay = hit(f)
  return decay + (1 - decay) * attack * attack * (3 - 2 * attack)
}
/** Качание через удар: −1…1, с остановкой в крайних точках. */
const swing = (p: number) => {
  const s = sin(PI * p)
  return Math.sign(s) * abs(s) ** 0.7
}

type Move = (p: number) => Partial<Pose>

/** Движения на восемь ударов; `p` — удары от начала движения. */
export const MOVES = {
  /** Пружинит и качает кулаками. */
  bounce: (p) => {
    const f = p % 1
    const k = hit(f)
    const s = floor(p) % 2 ? 1 : -1
    return { sy: 1.5 * sin(PI * f), hx: 0.2 * headHit(f), bx: 0.1 * k, rx: -1.1 - 0.5 * k * (s > 0 ? 1 : 0.2), lx: -1.1 - 0.5 * k * (s < 0 ? 1 : 0.2), rz: 0.3, lz: -0.3, by: 0.14 * s * k }
  },
  /** Приставной шаг из стороны в сторону. */
  step: (p) => {
    const w = swing(p / 2)
    const up = abs(cos((PI * p) / 2))
    return { sx: 2.6 * w, sy: 0.9 * abs(sin(PI * p)), roll: -0.07 * w, bz: 0.08 * w, hz: 0.1 * w, rx: -0.5 - 0.35 * w, lx: -0.5 + 0.35 * w, rz: 0.35 + 0.3 * w, lz: -0.35 + 0.3 * w, rlz: -0.16 * max(0, -w) * up - 0.08, llz: 0.16 * max(0, w) * up + 0.08, hx: 0.1 * headHit(p % 1) }
  },
  /** Шаффл: ноги бегут на месте, руки навстречу. */
  shuffle: (p) => {
    const w = sin(PI * p)
    return { rlx: 0.62 * w, llx: -0.62 * w, rx: -0.75 * w - 0.35, lx: 0.75 * w - 0.35, sy: 1.1 * abs(w), bx: 0.12, by: 0.16 * w, hx: 0.14 * headHit(p % 1) }
  },
  /** Флосс: руки в одну сторону, бёдра в другую. */
  floss: (p) => {
    const w = swing(p)
    const front = floor(p) % 2 ? 1 : -1
    return { rz: 0.72 * w, lz: 0.72 * w, rx: 0.26 * front, lx: 0.26 * front, sx: -0.9 * w, bz: -0.13 * w, hz: 0.07 * w, sy: 0.5 * abs(w), rlz: 0.05 * w, llz: 0.05 * w }
  },
  /** Руки вверх, волной. */
  wave: (p) => {
    const w = swing(p / 2)
    return { rx: -2.85, lx: -2.85, rz: 0.36 * w - 0.12, lz: 0.36 * w + 0.12, bz: -0.12 * w, sx: 0.8 * w, hz: -0.1 * w, sy: 1.1 * sin(PI * (p % 1)), hx: -0.12 }
  },
  /** Робот: поза на удар, между ударами стоит. */
  robot: (p) => {
    const i = floor(p) % 4
    const e = 1 - (1 - Math.min(1, (p % 1) / 0.22)) ** 3
    const at = (n: number) => ([[-1.5, 0, -0.35, 0.3], [-1.5, -1.5, 0, 0], [0, -1.5, 0.35, -0.3], [-2.6, -0.4, 0, 0.2]] as const)[(n + 4) % 4]!
    const [a, b] = [at(i - 1), at(i)]
    const m = (k: 0 | 1 | 2 | 3) => a[k] + (b[k] - a[k]) * e
    return { rx: m(0), lx: m(1), by: m(2), hy: m(3), sy: 0.35 * (1 - e) }
  },
  /** Твист корпусом на носках. */
  twist: (p) => {
    const w = swing(p)
    return { by: 0.4 * w, hy: -0.4 * w, rx: -1.15, lx: -1.15, rz: 0.4 + 0.2 * w, lz: -0.4 + 0.2 * w, sy: 0.5 + 0.4 * abs(w), rlx: 0.2 * w, llx: -0.2 * w, bx: 0.06 }
  },
} satisfies Record<string, Move>
export type MoveId = keyof typeof MOVES
const ALL = Object.keys(MOVES) as MoveId[]
/** Под спокойную музыку — плавное: шаг, волна, твист, пружинка. */
const CALM: readonly MoveId[] = ['step', 'wave', 'twist', 'bounce']
const CALM_BPM = 96

/** Кивает в такт: так он слушает между танцами и под незнакомую музыку. */
const listen: Move = (p) => {
  const f = p % 1
  const k = hit(f)
  const w = swing(p / 2)
  return { hx: 0.17 * headHit(f), hz: 0.05 * w, bz: 0.025 * w, sx: 0.35 * w, rlx: 0.1 * k, sy: 0.12 * (1 - k), rx: -0.05 * k, lx: -0.05 * k }
}

/** Сперва кивает, через пару секунд пускается в пляс. */
const WARM_S = 2.4
const PHRASE = 8
/** Танцует столько фраз, потом столько слушает: без перерыва пляска надоедает. */
const DANCE: readonly [number, number] = [3, 5]
const REST_S: readonly [number, number] = [14, 26]
/** Музыка оборвалась: замер с поднятой рукой. */
const FROZEN_S = 0.55
const FADE_S = 0.3
/** Счёт поправляется к дорожке понемногу; ушёл дальше — встаёт сразу. */
const PULL = 3
const LOST = 0.4

export class Dance {
  /** Музыку выключили посреди танца: пора развести руками. */
  stopped = false
  private readonly random: () => number
  private readonly out = calm()
  private readonly from = calm()
  private src = ''
  /** Удары от начала дорожки, сглаженные. */
  private p = 0
  private seen = -1
  private heard = 0
  private move: MoveId | null = null
  private start = 0
  private until = 0
  private calm = false
  private rest = 0
  private last: MoveId[] = []
  private k = 1
  private frozen = 0

  constructor(random = Math.random) {
    this.random = random
  }

  get on(): boolean {
    return this.src !== '' || this.frozen > 0
  }
  get moving(): MoveId | null {
    return this.move
  }

  /** `free` — ничто другое его не занимает. Ответ — поза или null, когда музыки нет. */
  step(dt: number, now: Playing | null, free: boolean): Pose | null {
    this.stopped = false
    if (this.frozen > 0) {
      this.frozen -= dt
      if (now) this.frozen = 0
      else {
        if (this.frozen <= 0) {
          this.frozen = 0
          this.stopped = free
          return null
        }
        return this.out
      }
    }
    if (!now) {
      if (!this.src) return null
      this.src = ''
      const danced = this.move !== null
      this.move = null
      if (!danced || !free) return null
      this.frozen = FROZEN_S
      return this.out
    }
    const { bpm, first, known } = tempoOf(now.src, now.beat)
    this.calm = bpm < CALM_BPM
    const real = ((now.at - first) * bpm) / 60
    if (now.src !== this.src) {
      this.src = now.src
      this.p = real
      this.heard = 0
      this.rest = 0
      this.move = null
      Object.assign(this.from, this.out)
      this.k = 0
    }
    this.p += (dt * bpm) / 60
    // Часы дорожки идут рывками: верим им в миг, когда они сдвинулись, между рывками считаем сами.
    if (now.at !== this.seen) {
      const gap = now.at - this.seen
      this.seen = now.at
      const off = real - this.p
      this.p += Math.abs(off) > LOST ? off : off * Math.min(1, PULL * Math.max(dt, Math.min(0.3, Math.abs(gap))))
    }
    this.heard = free ? this.heard + dt : 0
    this.rest -= dt
    const beat = floor(this.p)
    if (!free) this.go(null)
    else if (!this.move) {
      // В пляс — с начала фразы, не посреди неё.
      if (known && this.heard > WARM_S && this.rest <= 0 && ((beat % PHRASE) + PHRASE) % PHRASE < 1) {
        this.until = beat + PHRASE * (DANCE[0] + floor(this.random() * (DANCE[1] - DANCE[0] + 1)))
        this.go(this.pick(), beat)
      }
    } else if (beat >= this.until) {
      this.rest = REST_S[0] + (REST_S[1] - REST_S[0]) * this.random()
      this.go(null)
    } else if (beat >= this.start + PHRASE) this.go(this.pick(), beat)
    this.k = Math.min(1, this.k + dt / FADE_S)
    const at = ((this.p % 1024) + 1024) % 1024
    const pose = this.move ? MOVES[this.move](max(0, this.p - this.start)) : listen(at)
    return blend(this.out, this.from, { ...pose, eyes: this.move ? 0.35 : 0.8 }, this.k * this.k * (3 - 2 * this.k))
  }

  private pick(): MoveId {
    const from = this.calm ? CALM : ALL
    const left = from.filter((m) => !this.last.slice(this.calm ? -2 : -3).includes(m))
    const id = left[floor(this.random() * left.length)] ?? from[0]!
    this.last = [...this.last, id].slice(-3)
    return id
  }

  private go(move: MoveId | null, beat = 0): void {
    if (move === this.move && move === null) return
    Object.assign(this.from, this.out)
    this.k = 0
    this.move = move
    this.start = beat
  }
}

/** Доля удара 0…1 — для проверки, что фигура попадает в такт. */
export const phase = (beats: number): number => ((beats % 1) + 1) % 1
