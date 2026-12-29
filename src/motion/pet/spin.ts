/**
 * Кручение фигуры рукой. Тянут — идёт за рукой один к одному; отпустили — летит по инерции и, теряя ход, без рывка
 * доворачивается лицом к игроку. Скорость нигде не рвётся: рука передаёт её инерции, инерция — пружине.
 */

/** Рад/с: медленнее этого инерция отдаёт фигуру пружине. */
const CATCH = 3.2
/** Трение свободного хода, 1/с. */
const DRAG = 1.55
const TOP = 26
/** Пружина возврата: чуть мягче критической — доходит с едва заметным добором. */
const STIFF = 30
const DAMP = 2 * Math.sqrt(STIFF) * 0.86
/** Пружина входит в силу не сразу: иначе в миг перехвата видно рывок. */
const RAMP_S = 0.28
/** Рука стояла дольше — бросили без хода. */
const STALE_MS = 90
const TAU = Math.PI * 2

export class Spin {
  yaw: number
  vel = 0
  /** Сколько оборотов подряд раскручен: от этого кружится голова. Гаснет, когда о нём узнали. */
  turns = 0
  private hand: { x: number; yaw: number; at: number } | null = null
  private free = false
  private ramp = 1
  private goal: number | null = null
  private readonly perPixel: number

  constructor(yaw: number, perPixel: number) {
    this.yaw = yaw
    this.perPixel = perPixel
  }

  get held(): boolean {
    return this.hand !== null
  }
  /** Стоит лицом и не движется: кадры на это не нужны. */
  get calm(): boolean {
    return !this.hand && !this.free && this.goal === null
  }

  grab(x: number, at: number): void {
    this.hand = { x, yaw: this.yaw, at }
    this.free = false
    this.goal = null
    this.vel = 0
    this.turns = 0
  }

  drag(x: number, at: number): void {
    const h = this.hand
    if (!h) return
    const yaw = this.yaw + (x - h.x) * this.perPixel
    const dt = (at - h.at) / 1000
    if (dt > 0) {
      const v = (yaw - this.yaw) / dt
      // Скорость руки — среднее последних движений: один дрожащий кадр её не решает.
      this.vel += (v - this.vel) * (1 - Math.exp(-dt / 0.035))
    }
    this.turns += Math.abs(yaw - this.yaw) / TAU
    this.yaw = yaw
    h.x = x
    h.at = at
  }

  release(at: number): void {
    const h = this.hand
    if (!h) return
    this.hand = null
    if (at - h.at > STALE_MS) this.vel = 0
    this.vel = Math.max(-TOP, Math.min(TOP, this.vel))
    this.free = Math.abs(this.vel) > CATCH
    this.goal = null
    this.ramp = 0
  }

  /** Сразу в позу: движение выключено или фигуру ставят заново. */
  put(yaw: number): void {
    this.yaw = yaw
    this.vel = 0
    this.hand = null
    this.free = false
    this.goal = null
  }

  /** Толкнуть саму: полный оборот и лицом к игроку. */
  push(vel: number): void {
    if (this.hand) return
    this.vel = vel
    this.free = true
    this.goal = null
    this.turns = 0
  }

  /** Повернуться самой к новой позе тем же ходом. */
  go(): void {
    if (!this.hand && !this.free && this.goal === null) this.ramp = 0
  }

  step(dt: number, home: number): number {
    if (this.hand || dt <= 0) return this.yaw
    if (this.free) {
      this.vel *= Math.exp(-DRAG * dt)
      this.yaw += this.vel * dt
      this.turns += Math.abs(this.vel * dt) / TAU
      if (Math.abs(this.vel) > CATCH) return this.yaw
      this.free = false
      // Дальше по ходу, если до лица меньше оборота в ту же сторону и ход ещё есть.
      this.goal = nearest(this.yaw + this.vel * 0.42, home)
      this.ramp = 0
      return this.yaw
    }
    this.goal = nearest(this.goal ?? this.yaw + this.vel * 0.12, home)
    this.ramp = Math.min(1, this.ramp + dt / RAMP_S)
    const k = STIFF * this.ramp * this.ramp
    const steps = Math.max(1, Math.ceil(dt / 0.008))
    for (let i = 0; i < steps; i++) {
      this.vel += ((this.goal - this.yaw) * k - this.vel * DAMP * (0.35 + 0.65 * this.ramp)) * (dt / steps)
      this.yaw += this.vel * (dt / steps)
    }
    if (Math.abs(this.goal - this.yaw) < 0.0015 && Math.abs(this.vel) < 0.01) {
      this.yaw = this.goal
      this.vel = 0
      this.goal = null
    }
    return this.yaw
  }
}

/** Тот оборот позы `home`, что ближе всего к углу `at`. */
export const nearest = (at: number, home: number): number => home + Math.round((at - home) / TAU) * TAU
