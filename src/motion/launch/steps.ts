/**
 * «Играть»: где герой и чем занят. Чистый счёт без three.js — расстояние до портала, поворот, меч, плёнка.
 * Рамка собирается сразу и целиком, ход загрузки показывает плёнка внутри неё. Всё интегрируется по кадрам,
 * поэтому отмена и возврат подхватывают героя там, где он сейчас.
 */
export type Goal = 'ready' | 'in' | 'out'

/** Блок рамки портала, в единицах фигуры (рост 32). */
export const BLOCK = 11
/** Портал стоит позади героя. */
export const DEPTH = 27
/** За плоскостью портала герой уже не виден. */
export const GONE = DEPTH + 7
/** Последний блок ударил в место: рамка стоит. */
export const FRAMED_S = 1.2
/** Рамка осыпалась, полежала и рассыпалась в пыль. */
export const FALL_S = 1.7
/** Отсюда герой отрывается от пола. */
const JUMP = DEPTH - 17
const RUN = 74
const TURN = Math.PI / 0.24
const DRAW_S = 0.42
const SIDE_S = 0.5

export interface Scene {
  goal: Goal
  /** Доля запуска 0…1. */
  built: number
  /** Меч: 0 — за спиной, 1 — в стойке. */
  sword: number
  /** Поворот от лица к порталу: 0…π. */
  turn: number
  /** Путь к порталу: 0 — на месте, GONE — внутри. */
  way: number
  /** Сколько рамка уже собирается, с. */
  age: number
  /** Сколько прошло с тех пор, как рамку велено разобрать; −1 — стоит. */
  fall: number
  /** Плёнка: 0 — пусто, 1 — до верха. */
  film: number
  /** Портал открылся: 0…1. */
  lit: number
  run: number
  /** Отошёл в сторону от проёма, чтобы плёнку было видно: 0…1. */
  side: number
}

export const start = (): Scene => ({ goal: 'ready', built: 0, sword: 0, turn: 0, way: 0, age: 0, fall: -1, film: 0, lit: 0, run: 0, side: 0 })

const to = (from: number, goal: number, step: number) => (from < goal ? Math.min(goal, from + step) : Math.max(goal, from - step))

export const framed = (s: Scene) => s.fall < 0 && s.age >= FRAMED_S
export const inside = (s: Scene) => s.way >= GONE
/** Всё убрано: сцену можно отдать обычной стойке. */
export const over = (s: Scene) => s.goal === 'out' && s.way <= 0 && s.sword <= 0 && s.fall > FALL_S

export function step(s: Scene, dt: number): void {
  s.age += dt
  if (s.fall >= 0) s.fall += dt

  // К проёму и от него — по прямой: в сторону он отходит только ждать.
  const aside = s.goal === 'ready' && framed(s) ? 1 : s.goal === 'in' && s.way === 0 && s.turn < 1.2 ? s.side : 0
  s.side = to(s.side, aside, dt / (s.goal === 'ready' ? SIDE_S : 0.22))

  if (s.goal === 'out') {
    if (inside(s)) s.turn = 0
    // Вышел лицом к игроку; перехвачен на бегу внутрь — сначала разворот, потом назад.
    s.turn = to(s.turn, 0, TURN * dt)
    const ready = s.turn < 0.9
    s.way = ready ? to(s.way, 0, RUN * dt) : s.way
    s.run = to(s.run, ready && s.way > 0 ? 1 : 0, dt / 0.1)
    if (s.way < JUMP) {
      s.lit = to(s.lit, 0, dt / 0.14)
      s.film = to(s.film, 0, dt / 0.22)
      if (s.fall < 0 && s.film < 0.4) s.fall = 0
    }
    if (s.way <= 0) s.sword = to(s.sword, 0, dt / DRAW_S)
    return
  }
  s.sword = to(s.sword, 1, dt / DRAW_S)
  if (framed(s)) {
    const want = s.goal === 'in' ? 1 : Math.min(1, s.built)
    // Плёнка догоняет ход загрузки мягко, а когда игра готова — дотекает доверху быстро.
    s.film = s.goal === 'in' ? to(s.film, 1, dt / 0.4) : Math.max(s.film, s.film + (want - s.film) * (1 - Math.exp(-4 * dt)))
  }
  if (s.goal === 'ready') return
  if (s.film >= 1) s.lit = to(s.lit, 1, dt / 0.18)
  if (s.sword < 0.8 || s.film < 0.75) return
  s.turn = to(s.turn, Math.PI, TURN * dt)
  const go = s.turn > 1.9 && s.lit > 0.4
  if (go) s.way = to(s.way, GONE, RUN * dt)
  s.run = to(s.run, go && !inside(s) ? 1 : 0, dt / 0.1)
}

/** Высота ног над полом: в портал и из него — прыжок через нижний ряд, порог которого на высоте `sill`. */
export function hop(way: number, sill: number): number {
  if (way <= JUMP) return 0
  const p = Math.min(1, (way - JUMP) / (DEPTH - 3 - JUMP))
  return sill * p + 7 * Math.sin(Math.PI * p)
}
export const airborne = (way: number) => way > JUMP && way < GONE

/** Уходя вглубь, герой меньше: в проём должен пройти и с крыльями. */
export const shrink = (way: number, end: number) => 1 - (1 - end) * Math.max(0, Math.min(1, (way - JUMP) / 17))
