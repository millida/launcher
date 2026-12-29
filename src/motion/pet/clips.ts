import type { Pose } from './rig'
import { juggle, JUGGLE_S } from './toy'

/**
 * Чувства телом: каждое — короткая сценка, поза от времени. Углы — прибавка к спокойной стойке (rig.ts). Начало и конец
 * сводит с покоем feelings.ts, поэтому сценка может начинаться и кончаться не нулём.
 */
export interface Clip {
  s: number
  /** Сколько взгляда остаётся за курсором. */
  eyes: number
  pose(t: number): Partial<Pose>
}

const { sin, cos, abs, max, min, PI } = Math
const clamp = (v: number) => max(0, min(1, v))
const ss = (v: number) => {
  const x = clamp(v)
  return x * x * (3 - 2 * x)
}
/** Поднялось к a за `r`, держится до b, опустилось за `f`. */
const hold = (t: number, a: number, b: number, r = 0.18, f = 0.25) => ss((t - a) / r) * (1 - ss((t - b) / f))
/** Прыжок длиной `d` с момента `a`. */
const jump = (t: number, a: number, d: number) => (t > a && t < a + d ? sin((PI * (t - a)) / d) : 0)

/** Руки накрест на груди. */
const crossed = (k: number) => ({ rx: -1.02 * k, rz: 1.02 * k, lx: -0.8 * k, lz: -1.02 * k })

const clip = (s: number, eyes: number, pose: (t: number) => Partial<Pose>): Clip => ({ s, eyes, pose })

/** Рука к голове: правая накрывает лоб или макушку. */
const HEAD_HAND = { rx: -2.66, rz: 0.32 }

export const CLIPS = {
  /** Щелчок в лобби: подскочил и поправил шапку — сам пошёл выбирать. */
  hop: clip(0.75, 0.6, (t) => {
    const up = jump(t, 0.05, 0.3)
    const fix = hold(t, 0.12, 0.55)
    return { sy: up * 4.4 - hold(t, 0, 0.03, 0.03, 0.05) * 0.8, bx: 0.1 * fix, rx: HEAD_HAND.rx * fix, rz: HEAD_HAND.rz * fix, lx: -0.5 * up, lz: 0.5 * up, rlx: -0.35 * up, llx: 0.3 * up, hz: 0.1 * fix }
  }),
  /** Ткнули: отшатнулся и тряхнул головой. */
  ouch: clip(1, 0.35, (t) => {
    const push = ss(t / 0.09) * (1 - ss((t - 0.32) / 0.5))
    const shake = sin(t * 34) * hold(t, 0.1, 0.55, 0.08, 0.3)
    return { sz: -2.4 * push, sy: jump(t, 0, 0.2) * 1.1, tip: -0.2 * push, bx: -0.12 * push, hx: -0.12 * push, hy: shake * 0.3, hz: shake * 0.12, rx: -0.75 * push, rz: -0.5 * push, lx: -0.6 * push, lz: 0.5 * push, rlx: 0.28 * push, llx: -0.22 * push }
  }),
  ouchLeft: clip(1, 0.35, (t) => {
    const push = ss(t / 0.09) * (1 - ss((t - 0.3) / 0.5))
    return { sx: 1.7 * push, roll: -0.14 * push, bz: -0.14 * push, by: -0.3 * push, hz: 0.22 * push, hx: 0.1 * push, rx: -1.35 * push, rz: 0.5 * push, lz: 0.65 * push, llz: 0.22 * push }
  }),
  ouchBelly: clip(1.1, 0.3, (t) => {
    const fold = ss(t / 0.1) * (1 - ss((t - 0.42) / 0.5))
    return { bx: 0.5 * fold, sz: -1.2 * fold, hx: -0.28 * fold, rx: -0.8 * fold, rz: 0.75 * fold, lx: -0.8 * fold, lz: -0.75 * fold, rlx: 0.16 * fold, llx: -0.16 * fold }
  }),
  /** Надулся: руки накрест, топает ногой. */
  angry: clip(1.5, 0.5, (t) => {
    const k = ss(t / 0.24)
    const stamp = max(0, sin(t * 11)) * hold(t, 0.35, 1.3, 0.1, 0.1)
    return { ...crossed(k), bx: -0.06 * k, hx: 0.16 * k, hy: sin(t * 17) * 0.12 * hold(t, 0.2, 0.7), rlx: -0.42 * stamp, sy: 0.1 * stamp }
  }),
  /** Стоит спиной и дуется; из-за плеча поглядывает. */
  sulk: clip(3, 0, (t) => {
    const peek = hold(t, 1.7, 2.35, 0.25, 0.25)
    return { ...crossed(1), hx: 0.24 - 0.2 * peek, hy: -0.95 * peek, by: -0.22 * peek, sy: sin(t * 2.4) * 0.12 }
  }),
  /** Мир: вздохнул, кивнул и махнул рукой. */
  forgive: clip(1.9, 0.8, (t) => {
    const sigh = hold(t, 0, 0.3, 0.25, 0.3)
    const wave = hold(t, 0.55, 1.5, 0.2, 0.3)
    return { sy: 0.4 * sigh, bx: -0.08 * sigh, hx: -0.12 * sigh + 0.24 * max(0, sin((t - 0.4) * 11)) * hold(t, 0.4, 0.9, 0.05, 0.1), rx: -2.5 * wave, rz: (-0.35 + sin(t * 15) * 0.3) * wave, hz: -0.1 * wave }
  }),
  /** Гладят по голове: жмурится, плечи вверх, покачивается. Идёт, пока гладят. */
  pleased: clip(1.6, 0.25, (t) => {
    const w = sin((t * 2 * PI) / 1.6)
    return { hx: 0.2, hz: 0.15 * w, roll: 0.035 * w, sx: 0.4 * w, sy: 0.25, rz: 0.1, lz: -0.1, rx: -0.12, lx: -0.12, bx: 0.05 }
  }),
  /** Радость: три прыжка с руками вверх. */
  joy: clip(1.95, 0.5, (t) => {
    const b = (t % 0.58) / 0.58
    const up = t < 1.74 ? sin(PI * b) : 0
    const k = ss(t / 0.3)
    return { sy: up * 4.6, rx: -2.75 * k, rz: (-0.28 - 0.25 * sin(t * 13)) * k, lx: -2.75 * k, lz: (0.28 - 0.25 * sin(t * 13)) * k, hx: -0.18 * k, rlx: 0.4 * up, llx: -0.32 * up, rlz: -0.12 * up, llz: 0.12 * up }
  }),
  /** Обновка: оглядел себя справа и слева, остался доволен. */
  admire: clip(3, 0, (t) => {
    const r = hold(t, 0.1, 1, 0.28, 0.28)
    const l = hold(t, 1.2, 2.05, 0.28, 0.28)
    const nod = hold(t, 2.35, 2.8, 0.12, 0.2)
    return { hx: 0.42 * (r + l) + 0.16 * max(0, sin((t - 2.35) * 13)) * nod, hy: -0.72 * r + 0.72 * l, by: -0.34 * r + 0.34 * l, rx: -0.35 * r - 1 * nod, rz: -0.55 * r - 0.1 * l + 0.5 * nod, lz: 0.55 * l + 0.1 * r, lx: -0.35 * l, rlz: -0.06 * r, llz: 0.06 * l }
  }),
  /** Снял вещь: пожал плечами. */
  shrug: clip(1.2, 0.7, (t) => {
    const k = hold(t, 0.05, 0.75, 0.16, 0.3)
    return { rx: -0.7 * k, rz: -0.66 * k, lx: -0.7 * k, lz: 0.66 * k, sy: 0.45 * k, hz: 0.2 * k, hx: 0.05 * k }
  }),
  /** Плащ: взмахнул полой. */
  cape: clip(1.9, 0.2, (t) => {
    const wind = hold(t, 0.05, 0.34, 0.2, 0.14)
    const sweep = hold(t, 0.4, 1.35, 0.12, 0.35)
    return { by: -0.55 * wind + 0.5 * sweep, rx: -0.95 * wind + 0.95 * sweep, rz: 0.95 * wind - 0.8 * sweep, lx: -0.25 * sweep, hx: -0.12 * sweep, hy: -0.35 * sweep, bx: -0.06 * sweep, llx: -0.22 * sweep, rlx: 0.2 * sweep }
  }),
  /** Меч или вещь в руке: два удара крест-накрест. */
  slash: clip(1.5, 0.3, (t) => {
    const a = ss((t - 0.05) / 0.18) - ss((t - 0.3) / 0.12)
    const b = ss((t - 0.5) / 0.2) - ss((t - 0.78) / 0.12)
    const after = hold(t, 0.32, 0.5, 0.1, 0.2) + hold(t, 0.8, 1.1, 0.1, 0.3)
    return { rx: -2.7 * a - 2.5 * b - 0.55 * after, rz: -0.5 * a + 0.55 * b, by: 0.4 * a - 0.45 * b - 0.15 * after, bx: 0.16 * after, llx: -0.32 * after, rlx: 0.26 * after, lx: 0.4 * after, lz: 0.2 }
  }),
  /** Питомец: присел и погладил. */
  stroke: clip(2.5, 0, (t) => {
    const k = hold(t, 0.05, 1.95, 0.28, 0.35)
    return { bx: 0.62 * k, by: -0.35 * k, sy: -1.1 * k, hx: 0.22 * k, hy: -0.35 * k, rx: (-0.75 + 0.16 * sin(t * 8)) * k, rz: (-0.42 + 0.1 * cos(t * 8)) * k, lx: 0.4 * k, rlx: 0.42 * k, llx: -0.4 * k }
  }),
  /** Шапка: поправил обеими руками и кивнул. */
  hat: clip(1.7, 0.35, (t) => {
    const k = hold(t, 0.05, 1.05, 0.22, 0.28)
    const tug = sin(t * 12) * hold(t, 0.35, 0.9, 0.1, 0.1)
    return { rx: -2.65 * k, rz: (0.24 + 0.05 * tug) * k, lx: -2.65 * k, lz: (-0.24 + 0.05 * tug) * k, hy: 0.14 * tug, hx: 0.12 * k + 0.16 * hold(t, 1.2, 1.35, 0.1, 0.2) }
  }),
  /** Крылья: расправил плечи и привстал на носки. */
  wings: clip(2, 0.3, (t) => {
    const k = hold(t, 0.1, 1.45, 0.3, 0.35)
    return { rx: 0.35 * k, rz: (-1.25 + 0.14 * sin(t * 9)) * k, lx: 0.35 * k, lz: (1.25 - 0.14 * sin(t * 9)) * k, bx: -0.12 * k, hx: -0.16 * k, sy: (0.9 + 0.35 * sin(t * 9)) * k }
  }),
  /** Вошёл друг. */
  wave: clip(2.1, 0.7, (t) => {
    const k = hold(t, 0, 1.7, 0.32, 0.36)
    return { rx: -2.55 * k, rz: (-0.4 + 0.34 * sin(t * 13)) * k, sy: abs(sin(t * 6.5)) * 0.6 * k, hz: -0.12 * k, bz: 0.06 * k }
  }),
  /** Раскрутили: земля ещё едет, потом тряхнул головой и пришёл в себя. */
  dizzy: clip(3.1, 0, (t) => {
    const k = (1 - ss((t - 1.6) / 0.8)) * ss(t / 0.15)
    const a = t * 5.4
    const shake = sin(t * 27) * hold(t, 2.3, 2.75, 0.08, 0.2)
    return { roll: 0.15 * sin(a) * k, tip: 0.1 * cos(a * 0.9) * k, sx: 1.5 * sin(a) * k, sz: 0.9 * cos(a * 0.9) * k, hx: (0.12 + 0.2 * cos(a * 1.1)) * k, hz: 0.28 * sin(a * 1.1) * k, hy: 0.42 * shake, rz: (-0.6 - 0.25 * sin(a)) * k, lz: (0.6 - 0.25 * sin(a)) * k, rlx: 0.3 * sin(a) * k, llx: -0.3 * sin(a) * k, rlz: -0.12 * k, llz: 0.12 * k }
  }),

  /* Скучает. */
  yawn: clip(3, 0.1, (t) => {
    const k = hold(t, 0.15, 1.75, 0.5, 0.45)
    const after = hold(t, 2, 2.6, 0.2, 0.3)
    return { hx: -0.42 * k + 0.2 * after, rx: -2.12 * k, rz: 0.5 * k, lx: (-2.75 - 0.1 * sin(t * 7)) * k, lz: 0.3 * k, bx: -0.12 * k + 0.12 * after, sy: 0.6 * k - 0.2 * after, hy: 0.1 * after }
  }),
  stretch: clip(2.7, 0.15, (t) => {
    const k = hold(t, 0.1, 1.85, 0.45, 0.4)
    const lean = sin(t * 2.5) * k
    return { rx: -2.95 * k, rz: 0.12 * k, lx: -2.95 * k, lz: -0.12 * k, bz: 0.2 * lean, hz: -0.12 * lean, hx: -0.16 * k, sy: 0.8 * k }
  }),
  scratch: clip(2.3, 0.55, (t) => {
    const k = hold(t, 0.05, 1.8, 0.25, 0.3)
    return { rx: (-2.62 + 0.07 * sin(t * 24)) * k, rz: (0.4 + 0.06 * cos(t * 24)) * k, hz: 0.17 * k, hx: 0.06 * k, lx: 0.1 * k }
  }),
  think: clip(3.6, 0.45, (t) => {
    const k = hold(t, 0.05, 3, 0.35, 0.4)
    const other = ss((t - 1.6) / 0.4)
    return { rx: -1.9 * k, rz: 0.52 * k, lx: -0.95 * k, lz: -0.95 * k, hx: (0.06 - 0.2 * other) * k, hz: (0.14 - 0.26 * other) * k, bz: 0.03 * k }
  }),
  kick: clip(1.9, 0.1, (t) => {
    const down = hold(t, 0.05, 1.3, 0.25, 0.35)
    const back = hold(t, 0.35, 0.55, 0.18, 0.1)
    const go = hold(t, 0.62, 0.82, 0.1, 0.35)
    return { hx: 0.42 * down, rlx: 0.55 * back - 0.75 * go, bx: 0.08 * back - 0.06 * go, lx: -0.3 * go + 0.2 * back, rx: 0.3 * go, rz: -0.08, lz: 0.08, roll: 0.03 * go }
  }),
  rock: clip(3, 0.7, (t) => {
    const k = hold(t, 0.1, 2.5, 0.3, 0.4)
    const w = sin(t * 4.2) * k
    return { tip: 0.05 * w, sy: 0.45 * abs(w), rx: 0.5 * k, rz: 0.3 * k, lx: 0.5 * k, lz: -0.3 * k, hx: -0.05 * w }
  }),
  /** Сел на землю чуть позади, болтает ногой, потом вскочил. */
  sit: clip(8, 0.85, (t) => {
    const k = hold(t, 0, 7.1, 0.38, 0.26)
    const up = jump(t, 7.12, 0.34)
    return { sy: -9.9 * k + 2.2 * up, sz: -6.5 * k, rlx: (-1.5 + 0.1 * sin(t * 3)) * k, llx: (-1.5 - 0.1 * sin(t * 3)) * k, rlz: -0.2 * k, llz: 0.2 * k, rx: 0.62 * k, rz: -0.22 * k, lx: 0.62 * k, lz: 0.22 * k, bx: -0.16 * k, hz: 0.07 * sin(t * 0.9) * k }
  }),
  /** Достал меч и подбрасывает (toy.ts). */
  juggle: clip(JUGGLE_S, 0.1, juggle),
} satisfies Record<string, Clip>

export type ClipId = keyof typeof CLIPS
/** Чем занимает себя, когда скучно. */
export const BORED: readonly ClipId[] = ['yawn', 'stretch', 'scratch', 'think', 'kick', 'rock', 'sit', 'juggle']
