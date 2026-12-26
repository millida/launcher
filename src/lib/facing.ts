import { glide } from './glide'

/**
 * Куда стоит фигура (владелец 23.12.2026: «персонажи всегда лицом ко мне»). Сама она не вращается и спиной не
 * встаёт: с плащом и вещью за спиной корпус повёрнут чуть сильнее, чтобы вещь выглянула сбоку, с крыльями — почти
 * прямо, чтобы видны были оба крыла. Спину показывает только рука игрока, целиком вещь видна на карточке. Между позами
 * один короткий поворот кратчайшей дорогой; новый отменяет прежний.
 */
export type Stance = 'face' | 'open' | 'aside' | 'portrait' | 'behind'

/** Лёгкий поворот корпуса от прямого взгляда, 7°. */
const LEAN = 0.12
/** Вещь за спиной: 27°, лицо видно целиком. */
const ASIDE = 0.47
/** Крылья: 6°. Дальше одно крыло встаёт ребром и выглядит чёрной трещиной. */
const OPEN = 0.1
/** Страница игрока: 23° — видно бок головы и плеч. Строго с лица куб головы шире тела и кажется огромным. */
const PORTRAIT = 0.4
/** Со спины, вполоборота: итог сундуков показывает вещь за спиной ею самой, а не краем из-за плеча (владелец 26.12.2026). */
const BEHIND_YAW = Math.PI - 0.5
/** Насколько ткань плаща отходит вбок, чтобы её край был виден с лица: 10°. */
export const CLOTH_ASIDE = 0.17
export const TURN_MS = 250
export const LET_GO_MS = 300

const BEHIND = new Set(['CAPE', 'BACK'])
/** Поза от вещи, на которую смотрят, а без неё — от всего образа: надетые крылья держат фигуру прямо и под шапкой. */
export function stanceOf(lead: string | undefined, worn: readonly string[] = []): Stance {
  if (lead && BEHIND.has(lead)) return 'aside'
  if (lead === 'WINGS' || worn.includes('WINGS')) return 'open'
  return worn.some((slot) => BEHIND.has(slot)) ? 'aside' : 'face'
}

interface Standing {
  playerYaw: number
  /** Угол, при котором фигура смотрит прямо в камеру. */
  viewYaw: number
  setPlayerYaw(yaw: number): void
}

export const stanceYaw = (stance: Stance, viewYaw: number): number => viewYaw - (stance === 'behind' ? BEHIND_YAW : stance === 'aside' ? ASIDE : stance === 'portrait' ? PORTRAIT : stance === 'open' ? OPEN : LEAN)

/** Кратчайшая разница углов: −π…π. */
export const gapOf = (from: number, to: number): number => {
  const d = to - from
  return Math.atan2(Math.sin(d), Math.cos(d))
}

const turning = new WeakMap<Standing, () => void>()

/** Остановить поворот на полпути: фигуру взяли рукой. */
export const stopTurn = (engine: Standing): void => turning.get(engine)?.()

/** Поставить фигуру в позу; ms 0 — сразу. */
export function stand(engine: Standing, stance: Stance, ms = TURN_MS): void {
  stopTurn(engine)
  const from = engine.playerYaw
  const gap = gapOf(from, stanceYaw(stance, engine.viewYaw))
  if (ms <= 0 || Math.abs(gap) < 1e-3) return engine.setPlayerYaw(from + gap)
  const stop = glide(ms, (u) => {
    engine.setPlayerYaw(from + gap * (1 - (1 - u) ** 3))
    if (u === 1) turning.delete(engine)
  })
  turning.set(engine, () => {
    stop()
    turning.delete(engine)
  })
}
