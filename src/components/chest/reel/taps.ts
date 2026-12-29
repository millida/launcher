/**
 * Blows that open the chest, as in Brawl Stars (the owner, 25.12.2026: «seven or eight quick clicks, three is too few»). The hand
 * leads: a press is a blow in the same frame. No hand — the blows go by themselves. Pure rules, without a picture or a sound.
 */
/** Nobody presses: the chest waits for the hand this long, then beats by itself, and never opens sooner than OPEN_S (HQ, 26.12.2026). */
export const WAIT_S = 2
export const OPEN_S = 6
/** The hand has stopped half way: this long it is waited for, then the blows go on by themselves. */
export const PAUSE_S = 1.6
/** A blow by itself after the last one: with the hand gone, and in a chest nobody has touched. */
export const AUTO_S = 0.5
export const autoOf = (of: number): number => (OPEN_S - WAIT_S) / Math.max(1, of - 1)
/** Presses come faster than this — they stand in a queue: none is lost, and each is still seen. */
export const GAP_S = 0.1
/** After the last blow everything holds its breath. */
export const HUSH_S = 0.2
/** Blows of a chest that was bought, of the free one of every day, and of the next ones opened in a row. */
export const BLOWS = 8
export const DAILY_BLOWS = 5
export const ROW_BLOWS = [4, 2] as const
/** `before` — chests opened just now, one after another. */
export const blowsFor = (daily: boolean, before: number): number => (before ? ROW_BLOWS[Math.min(before, ROW_BLOWS.length) - 1]! : daily ? DAILY_BLOWS : BLOWS)

export class Taps {
  /** Blows made. */
  n = 0
  private queue = 0
  private last: number
  /** From here on the chest beats by itself. */
  private alone: number
  private auto: number
  /** `now` in seconds. `pace` — one of a row: it beats by itself from the start, a blow in so many seconds. */
  constructor(readonly of: number, now: number, private readonly pace = 0) {
    this.last = -9
    this.auto = pace || autoOf(of)
    this.alone = now + (pace || WAIT_S)
  }
  get over() {
    return this.n >= this.of
  }
  /** A hand. More presses than blows left are nothing: the chest is already opening. */
  press(now: number) {
    if (this.n + this.queue < this.of) this.queue++
    if (!this.pace) (this.alone = now + PAUSE_S), (this.auto = AUTO_S)
  }
  /** No press waits for its blow. */
  get free() {
    return !this.queue
  }
  /** The hand has gone: it may be called again. */
  idle(now: number) {
    return now >= this.alone - 0.3
  }
  /** Is a blow due now. `free` — the last one may be made: it is known what falls out. */
  due(now: number, free: boolean): boolean {
    if (this.over || (this.n === this.of - 1 && !free)) return false
    if (now - this.last < (this.queue ? Math.min(GAP_S, this.auto) : this.auto) - 1e-4 || (!this.queue && now < this.alone - 1e-4)) return false
    if (this.queue) this.queue--
    this.n++
    this.last = now
    return true
  }
}

/** Light of the seams: grey, green, blue, purple, gold, red; a relic stands above them. */
export const TOP_LEVEL = 6
/** Blows on which the light may jump a step: three of them, spread over the way, never the last one. */
export function jumpsOf(of: number): number[] {
  if (of <= 1) return []
  const last = of - 1, first = Math.max(1, Math.round(of * 0.36)), n = Math.min(3, last - first + 1)
  return Array.from({ length: n }, (_, i) => (n === 1 ? last : Math.round(first + ((last - first) * i) / (n - 1))))
}
/**
 * How many steps the light takes on this blow. `left` — chances left, this one included. The prize decides where it ends, chance only
 * decides when: a cheap thing may keep its one step for the last chance, a dear one has to hurry.
 */
export function climb(level: number, target: number, left: number, random: () => number = Math.random): number {
  const need = target - level
  if (need <= 0 || left <= 0) return 0
  if (need >= left) return Math.ceil(need / left)
  return random() < need / left ? 1 : 0
}

/** The shadow of the thing turns this long before the colour: the dearer, the longer (HQ, 25.12.2026). */
const HOLD_S = [0.8, 1, 1.3, 1.8, 2.5, 2.5, 2.5]
export const holdOf = (level: number): number => HOLD_S[Math.max(0, Math.min(TOP_LEVEL, level))]!
/** In a row of ten the cheap ones pass quickly, a dear one still takes its time. */
export const quickOf = (level: number): boolean => level < 4
/** A dear thing stops half way, as if that were all, and goes on. */
export const FALSE_STOP_S = 0.3
export const stopsHalfway = (level: number): boolean => level >= 3
/** Time of the shadow with its false stop taken out: `t` seconds since it rose → how far its turn has gone, 0…1. */
export function turned(t: number, level: number, all = holdOf(level)): number {
  if (!stopsHalfway(level) || all < 1) return Math.min(1, Math.max(0, t / all))
  const go = all - FALSE_STOP_S, half = go / 2
  return Math.min(1, Math.max(0, (t < half ? t : t < half + FALSE_STOP_S ? half : t - FALSE_STOP_S) / go))
}

/** What the body of the picture does after a blow: `t` seconds since it, `k` its strength 0…1. Squeezed, jumped, settled. */
export function kick(t: number, k: number): { sx: number; sy: number; up: number; push: number; roll: number } {
  const calm = { sx: 1, sy: 1, up: 0, push: 0, roll: 0 }
  if (t < 0 || t > 0.42 || k <= 0) return calm
  const down = Math.exp(-t * 26), hop = t < 0.03 ? 0 : Math.sin(Math.min(1, (t - 0.03) / 0.16) * Math.PI) * (t < 0.19 ? 1 : 0), ring = Math.exp(-t * 11) * Math.cos(t * 46)
  return {
    sx: 1 + k * (0.06 * down - 0.03 * hop + 0.01 * ring),
    sy: 1 - k * (0.09 * down - 0.06 * hop + 0.014 * ring),
    up: k * 0.028 * hop,
    push: k * 0.05 * Math.exp(-t * 13),
    roll: k * Math.exp(-t * 12) * Math.cos(t * 38),
  }
}
