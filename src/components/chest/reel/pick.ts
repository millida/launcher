import { endOf, type Cut, type Pack } from './pack'

/** Дольше пустого ожидания после нажатия не бывает: не успели — сразу приз на герое (штаб 25.12.2026). */
export const IDLE_S = 5
/** Столько ждать не заметно: рука ещё на кнопке, звук уже идёт. */
const SMOOTH_S = 1.2
/** Under the hand the chest lives without the film: it may come this late, the blows are still going. Sharpness is worth it. */
export const UNDER_S = 4
/** Картинка простояла столько — это уже ожидание, а не поздний кадр. */
const BLINK_S = 0.25
/** Между «Жми!» и ударом. */
const HAND_S = 0.5
/** Пока смотрят карточку сундука, приедет ещё столько секунд ролика. */
export const LOOK_S = 3
/** Кусок можно пускать, пока он доезжает: так же считает плёнка (film.ts, has). */
const RUN = 0.75

/**
 * Сколько секунд ролик простоит, если пустить его сейчас: `have` байт уже здесь, `rate` байт приезжает в секунду (0 — ещё не
 * мерили). Удар ждёт свой кусок, развязка — весь остаток.
 */
export function lag(p: Pack, c: Cut, have: number, rate: number, from = 'intro'): number {
  if (!rate) return 0
  const start = p.segs.findIndex((s) => s.name === from)
  let t = 0
  let worst = 0
  p.segs.slice(start).forEach((s, n, rest) => {
    if (s.loop) return void (t += HAND_S)
    // Кусок едет вместе со следующей за ним петлёй; первый нужен весь — на экране ещё ничего нет.
    const loop = rest.slice(n).findIndex((x) => x.loop)
    const run = rest.slice(n, loop < 0 ? undefined : n + loop + 1).reduce((a, x) => a + x.count, 0) / p.fps
    worst = Math.max(worst, (endOf(p, c, s.name) - have) / rate - t - (n ? run * RUN : 0))
    t += s.count / p.fps
  })
  return worst
}

/** Самый чёткий из тех, что не заставят ждать; заставят все — тот, с которым ждать меньше. */
export function pick<W extends { cut: Cut }>(p: Pack, ways: readonly W[], have: (c: Cut) => number, rate: number, from = 'intro', smooth = SMOOTH_S): { way: W; lag: number } | null {
  const all = ways.map((way) => ({ way, lag: lag(p, way.cut, have(way.cut), rate, from) }))
  return all.find((x) => x.lag <= smooth) ?? all.reduce<(typeof all)[number] | null>((a, b) => (a && a.lag <= b.lag ? a : b), null)
}

/** Пустое ожидание за весь сундук, секунды: до первого кадра, перед ударом и пока картинка стоит. Вышло — дальше сразу приз. */
export class Patience {
  private at = -1
  private stood = 0
  constructor(private spent = 0) {}
  /** Ждём ещё столько; true — больше нельзя. */
  wait(dt: number) {
    return (this.spent += dt) > IDLE_S
  }
  /** Кадр на экране; true — плёнка стоит, и ждать её больше нельзя. */
  see(frame: number, dt: number) {
    this.stood = frame === this.at ? this.stood + dt : 0
    this.at = frame
    return this.stood > BLINK_S && this.wait(dt)
  }
}
