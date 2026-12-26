/**
 * Часы сцены: всё движение и паузы идут по ним, а не по таймерам. Поэтому стоп-кадр останавливает
 * сразу всё, «пропустить» доигрывает остаток за один кадр, а раскадровка снимается шагами.
 */
export type Ease = (k: number) => number

export const linear: Ease = (k) => k
export const inQuad: Ease = (k) => k * k
export const inCubic: Ease = (k) => k * k * k
export const outCubic: Ease = (k) => 1 - (1 - k) ** 3
export const outQuint: Ease = (k) => 1 - (1 - k) ** 5
export const inOut: Ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2)
/** Перелёт за цель и возврат: c — сила перелёта. */
export const outBack =
  (c = 1.7): Ease =>
  (k) =>
    1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2

interface Tween {
  at: number
  ms: number
  ease: Ease
  step: (k: number) => void
  done: () => void
}

export class Clock {
  /** Время сцены, мс. Стоит на стоп-кадре. */
  now = 0
  /** Сколько времени сцены прошло за последний кадр: на стоп-кадре 0, в замедлении меньше настоящего. */
  dt = 0
  private slowMs = 0
  private slowK = 1
  private slowTail = 0
  /** Шаги этого кадра: доигранный зовёт следующий, поэтому список снимается заранее — в один и тот же массив. */
  private readonly turn: (Tween | null)[] = []
  private tweens = new Set<Tween>()
  /** Откуда начинается следующий шаг: с точного конца доигранного, а не с кадра — иначе каждый шаг цепочки терял бы до 16 мс. */
  private from = 0
  private frozen = 0
  private rushing = false
  private dead = false

  /** Стоп-кадр: сколько реальных миллисекунд сцена стоит. */
  freeze(ms: number) {
    if (!this.rushing) this.frozen = Math.max(this.frozen, ms)
  }
  get held() {
    return this.frozen > 0
  }

  /** Замедление на миг после удара: `ms` настоящего времени сцена идёт в `rate` раза медленнее. За последние `tail` мс ход возвращается к обычному. */
  slow(rate: number, ms: number, tail = 0) {
    if (this.rushing || !ms) return
    this.slowK = rate
    this.slowMs = ms
    this.slowTail = tail
  }

  tick(realMs: number) {
    this.dt = 0
    if (this.dead) return
    let ms = realMs
    if (this.frozen > 0) {
      const eat = Math.min(this.frozen, ms)
      this.frozen -= eat
      ms -= eat
      if (ms <= 0) return
    }
    if (this.slowMs > 0) {
      const eat = Math.min(this.slowMs, ms)
      const back = this.slowTail ? Math.max(0, 1 - this.slowMs / this.slowTail) : 0
      this.slowMs -= eat
      ms -= eat * (1 - this.slowK) * (1 - back * back)
    }
    this.now += ms
    this.dt = ms
    let ended = 0
    let n = 0
    for (const t of this.tweens) this.turn[n++] = t
    for (let i = 0; i < n; i++) {
      const t = this.turn[i]!
      this.turn[i] = null
      const k = t.ms <= 0 ? 1 : Math.min(1, (this.now - t.at) / t.ms)
      if (k < 0) continue
      t.step(t.ease(k))
      if (k >= 1 && this.tweens.delete(t)) {
        ended = Math.max(ended, t.at + t.ms)
        t.done()
      }
    }
    this.from = ended || this.now
  }

  tween(ms: number, step: (k: number) => void, ease: Ease = linear, delay = 0): Promise<void> {
    if (this.dead) return new Promise(() => {})
    if (this.rushing) {
      step(ease(1))
      return Promise.resolve()
    }
    return new Promise((done) => this.tweens.add({ at: this.from + delay, ms, ease, step, done }))
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {})
  }

  /** Отметка: что уже идёт сейчас. */
  mark(): ReadonlySet<unknown> {
    return new Set(this.tweens)
  }

  /** Всё, что началось после отметки, — сразу в последний кадр: дальше за эти же значения берётся следующий шаг. */
  finishSince(mark: ReadonlySet<unknown>) {
    for (const t of [...this.tweens]) {
      if (mark.has(t) || !this.tweens.delete(t)) continue
      t.step(t.ease(1))
      t.done()
    }
  }

  /** Доиграть всё сразу, пока `until` не завершится: следующие шаги сценария тоже мгновенные. */
  async rush(until: Promise<unknown>) {
    if (this.dead || this.rushing) return
    this.rushing = true
    this.frozen = this.slowMs = 0
    for (const t of [...this.tweens]) {
      if (!this.tweens.delete(t)) continue
      t.step(t.ease(1))
      t.done()
    }
    await until
    this.rushing = false
  }
  get hurry() {
    return this.rushing
  }

  dispose() {
    this.dead = true
    this.tweens.clear()
  }
}

/** Сколько настоящих миллисекунд займут `ms` времени сцены, если она начинается с замедления `slow(rate, slowMs, tail)`. */
export function stretch(ms: number, rate: number, slowMs: number, tail = 0): number {
  let real = 0
  let left = slowMs
  for (let at = 0; at < ms; real++) {
    const back = left > 0 && tail ? Math.max(0, 1 - left / tail) : 0
    at += left > 0 ? 1 - (1 - rate) * (1 - back * back) : 1
    left--
  }
  return real
}
