/**
 * «Играть»: где герой и чем занят. Чистый счёт без three.js — расстояние до портала, поворот, меч, кладка.
 * Всё интегрируется по кадрам, поэтому отмена и возврат подхватывают героя там, где он сейчас.
 */
export type Goal = 'ready' | 'in' | 'out'

/** Блок рамки портала, в единицах фигуры (рост 32). */
export const BLOCK = 11
/** Портал стоит позади героя. */
export const DEPTH = 34
/** За плоскостью портала герой уже не виден. */
export const GONE = DEPTH + 7
const RUN = 78
const TURN = Math.PI / 0.2
const DRAW_S = 0.42
const LAY_S = 0.2
const LAY_STEP_S = 0.024
/** Рамка 4×5 без середины. */
export const BLOCKS = 14

export interface Scene {
  goal: Goal
  /** Доля запуска 0…1: сколько рамки должно стоять. */
  built: number
  /** Меч: 0 — за спиной, 1 — в стойке. */
  sword: number
  /** Поворот от лица к порталу: 0…π. */
  turn: number
  /** Путь к порталу: 0 — на месте, GONE — внутри. */
  way: number
  /** Возраст каждого блока, с; отрицательный — ещё не лёг. */
  laid: number[]
  /** Сколько прошло с тех пор, как рамку велено разобрать; −1 — стоит. */
  fall: number
  /** Портал открыт: 0…1. */
  lit: number
  run: number
}

export const start = (): Scene => ({ goal: 'ready', built: 0, sword: 0, turn: 0, way: 0, laid: Array(BLOCKS).fill(-1), fall: -1, lit: 0, run: 0 })

const to = (from: number, goal: number, step: number) => (from < goal ? Math.min(goal, from + step) : Math.max(goal, from - step))

export const framed = (s: Scene) => s.laid.every((a) => a >= LAY_S * 0.6)
export const inside = (s: Scene) => s.way >= GONE
/** Всё убрано: сцену можно отдать обычной стойке. */
export const over = (s: Scene) => s.goal === 'out' && s.way <= 0 && s.sword <= 0 && s.fall > LAY_S + BLOCKS * 0.018

export function step(s: Scene, dt: number): void {
  const want = s.goal === 'in' ? BLOCKS : Math.min(BLOCKS, Math.ceil(s.built * BLOCKS))
  if (s.fall < 0) {
    let last = Infinity
    for (let i = 0; i < BLOCKS; i++) {
      if (s.laid[i]! >= 0) s.laid[i]! += dt
      else if (i < want && last >= LAY_STEP_S) s.laid[i] = 0
      last = s.laid[i]!
      if (last < 0) break
    }
  } else s.fall += dt

  if (s.goal === 'out') {
    if (inside(s)) s.turn = 0
    // Вышел лицом к игроку; перехвачен на бегу внутрь — сначала разворот, потом назад.
    s.turn = to(s.turn, 0, TURN * dt)
    const ready = s.turn < 0.9
    s.way = ready ? to(s.way, 0, RUN * dt) : s.way
    s.run = to(s.run, ready && s.way > 0 ? 1 : 0, dt / 0.1)
    if (s.way < DEPTH - 10) {
      s.lit = to(s.lit, 0, dt / 0.14)
      if (s.fall < 0) s.fall = 0
    }
    if (s.way <= 0) s.sword = to(s.sword, 0, dt / DRAW_S)
    return
  }
  s.sword = to(s.sword, 1, dt / DRAW_S)
  if (s.goal === 'ready') return
  if (framed(s)) s.lit = to(s.lit, 1, dt / 0.18)
  if (s.sword < 0.8) return
  s.turn = to(s.turn, Math.PI, TURN * dt)
  const go = s.turn > 1.9 && s.lit > 0.4
  if (go) s.way = to(s.way, GONE, RUN * dt)
  s.run = to(s.run, go && !inside(s) ? 1 : 0, dt / 0.1)
}

/** Высота ног над полом: в портал и из него — прыжок через нижний ряд. */
export function hop(way: number): number {
  const a = DEPTH - 18
  if (way <= a) return 0
  const p = Math.min(1, (way - a) / (DEPTH - 4 - a))
  return BLOCK * p + 7 * Math.sin(Math.PI * p)
}

/** Уходя вглубь, герой меньше: в проём должен пройти и с крыльями. */
export const shrink = (way: number) => 1 - 0.26 * Math.max(0, Math.min(1, (way - (DEPTH - 18)) / 18))

/** Как лежит блок: 0 — нет, 1 — на месте; падает сверху и чуть не долетает до размера. */
export function lay(s: Scene, i: number): { size: number; up: number } {
  const age = s.laid[i]!
  if (age < 0) return { size: 0, up: 0 }
  const p = 1 - (1 - Math.min(1, age / LAY_S)) ** 3
  if (s.fall < 0) return { size: 0.4 + 0.6 * p, up: (1 - p) * 14 }
  // Разбирается сверху вниз.
  const f = Math.max(0, Math.min(1, (s.fall - (BLOCKS - 1 - i) * 0.018) / LAY_S))
  return { size: (0.4 + 0.6 * p) * (1 - f), up: -6 * f * f }
}
