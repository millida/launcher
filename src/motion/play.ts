import { SOFT_CSS, soft, speedAt, spring } from './curve'
import { motionLevel } from './level'

/**
 * Одно движение одного элемента. Едет на композиторе (WAAPI: translate, scale, opacity — отдельными свойствами,
 * поэтому собственный transform элемента цел), перехватывается с полпути: новое движение начинается с того места
 * и с той скорости, где элемент стоит сейчас.
 */
export interface Pose {
  x: number
  y: number
  sx: number
  sy: number
  o: number
}
export const REST: Pose = { x: 0, y: 0, sx: 1, sy: 1, o: 1 }
const KEYS = ['x', 'y', 'sx', 'sy', 'o'] as const

export type Curves = 'soft' | 'spring'

interface Run {
  a: Animation
  from: Pose
  to: Pose
  ms: number
  delay: number
  curve: Curves
  v: Pose | null
}

export interface GlideOpts {
  from?: Partial<Pose>
  ms: number
  delay?: number
  curve?: Curves
  /** Место останется за элементом и после движения (по умолчанию конечная поза — обычное место). */
  hold?: boolean
}

const runs = new WeakMap<Element, Run>()
const held = new WeakMap<Element, Pose>()

export const canAnimate = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

const curveOf = (c: Curves) => (c === 'spring' ? spring : soft)

function poseAt(r: Run, p: number): Pose {
  const c = curveOf(r.curve)
  const out = {} as Pose
  for (const k of KEYS) {
    const d = r.to[k] - r.from[k]
    const v = r.v && d ? r.v[k] / d : 0
    out[k] = r.from[k] + d * c.at(p, v)
  }
  return out
}

/** Где элемент сейчас: в движении — посчитано по формуле, без чтения вёрстки. */
export function poseOf(el: Element): Pose {
  const r = runs.get(el)
  if (!r) return held.get(el) ?? REST
  const t = Number(r.a.currentTime ?? 0) - r.delay
  return poseAt(r, t / r.ms)
}

/** Скорость, единиц в миллисекунду. */
function speedOf(el: Element): Pose | null {
  const r = runs.get(el)
  if (!r) return null
  const p = (Number(r.a.currentTime ?? 0) - r.delay) / r.ms
  const c = curveOf(r.curve)
  const out = {} as Pose
  for (const k of KEYS) {
    const d = r.to[k] - r.from[k]
    out[k] = (d * speedAt(c, p, r.v && d ? r.v[k] / d : 0)) / r.ms
  }
  return out
}

const frame = (p: Pose): Keyframe => ({ translate: p.x + 'px ' + p.y + 'px', scale: p.sx + ' ' + p.sy, opacity: p.o })

const SAMPLES = 22
/** Сколько ждём конца сверх длины движения. */
const GRACE_MS = 200

function framesOf(r: Run): Keyframe[] {
  if (r.curve === 'soft') return [frame(r.from), frame(r.to)]
  const out: Keyframe[] = []
  // Пружина почти весь путь проходит в первой трети — там точек больше.
  for (let i = 0; i <= SAMPLES; i++) {
    const p = Math.pow(i / SAMPLES, 1.5)
    const f = frame(i === SAMPLES ? r.to : poseAt(r, p))
    f.offset = p
    f.opacity = Math.max(0, Math.min(1, Number(f.opacity)))
    out.push(f)
  }
  return out
}

function write(el: HTMLElement, p: Pose | null) {
  el.style.translate = p && (p.x || p.y) ? p.x + 'px ' + p.y + 'px' : ''
  el.style.scale = p && (p.sx !== 1 || p.sy !== 1) ? p.sx + ' ' + p.sy : ''
  el.style.opacity = p && p.o !== 1 ? String(p.o) : ''
}

/** Едет в `to`. Ответ — true, если доехал; false, если движение перехватили. */
export function glide(el: HTMLElement, to: Partial<Pose>, o: GlideOpts): Promise<boolean> {
  const goal = { ...REST, ...to }
  const from = o.from ? { ...REST, ...o.from } : poseOf(el)
  const speed = o.from ? null : speedOf(el)
  const curve = o.curve ?? 'soft'
  const delay = o.delay ?? 0
  runs.get(el)?.a.cancel()
  runs.delete(el)
  if (o.hold) held.set(el, goal)
  else held.delete(el)
  write(el, o.hold ? goal : null)
  if (!canAnimate || o.ms <= 0) return Promise.resolve(true)
  const v = speed && curve === 'spring' ? (Object.fromEntries(KEYS.map((k) => [k, speed[k] * o.ms])) as unknown as Pose) : null
  const run: Run = { a: null as unknown as Animation, from, to: goal, ms: o.ms, delay, curve, v }
  const a = el.animate(framesOf(run), { duration: o.ms, delay, fill: 'backwards', easing: curve === 'soft' ? SOFT_CSS : 'linear' })
  run.a = a
  runs.set(el, run)
  adopt(a)
  return new Promise((done) => {
    const arrived = () => {
      sure()
      if (runs.get(el) === run) runs.delete(el)
      done(true)
    }
    // Конец не пришёл (окно спрятали, движение потеряло линию времени): раздел не должен ждать его вечно.
    const sure = after(delay + o.ms + GRACE_MS, () => (runs.get(el) === run ? arrived() : done(false)))
    a.onfinish = arrived
    a.oncancel = () => {
      sure()
      done(false)
    }
  })
}

/** Снять движение и вернуть элемент на обычное место без анимации. */
export function settle(el: HTMLElement) {
  runs.get(el)?.a.cancel()
  runs.delete(el)
  held.delete(el)
  write(el, null)
}

export const isGliding = (el: Element) => runs.has(el)

/** Проявить: на «выключено» только это и остаётся. */
export const FADE_MS = 100
export const fadeIn = (el: HTMLElement, delay = 0) => glide(el, REST, { from: { o: 0 }, ms: motionLevel() === 'off' ? FADE_MS : 140, delay })

// ---------- раскадровка (только dev) ----------
// Время движения можно остановить и перемотать: window.__motion.hold(), .seek(мс). Кадр снимается ровно на своей
// миллисекунде, а не «когда успел снимок», — раскадровка показывает само движение, а не скорость съёмки.

let frozen = false
let clock = 0
const born = new Map<Animation, number>()
const timers: { at: number; fn: () => void }[] = []

export function adopt(a: Animation) {
  if (!import.meta.env.DEV || !frozen) return
  a.pause()
  a.currentTime = 0
  born.set(a, clock)
}

/** Отложить на ms; в раскадровке — по её часам. */
export function after(ms: number, fn: () => void): () => void {
  if (import.meta.env.DEV && frozen) {
    const t = { at: clock + ms, fn }
    timers.push(t)
    return () => void (timers.includes(t) && timers.splice(timers.indexOf(t), 1))
  }
  const id = window.setTimeout(fn, ms)
  return () => window.clearTimeout(id)
}

/** Часы движения для сцен, которые рисуют кадр сами. */
export const motionNow = () => (import.meta.env.DEV && frozen ? clock : performance.now())

function seek(ms: number) {
  const step = 8
  while (clock < ms) {
    clock = Math.min(ms, clock + step)
    for (const a of document.getAnimations()) {
      if (!born.has(a)) {
        const t = a.effect?.getComputedTiming()
        if (!t || t.duration === 'auto' || t.iterations === Infinity) continue
        a.pause()
        born.set(a, clock - step)
      }
    }
    for (const [a, at] of [...born]) {
      const t = a.effect?.getComputedTiming()
      const end = Number(t?.endTime ?? 0)
      if (clock - at >= end) {
        born.delete(a)
        a.finish()
      } else a.currentTime = clock - at
    }
    for (const t of [...timers].sort((x, y) => x.at - y.at)) {
      if (t.at > clock) continue
      timers.splice(timers.indexOf(t), 1)
      t.fn()
    }
  }
  window.dispatchEvent(new CustomEvent('m-motion-seek', { detail: ms }))
}

if (import.meta.env.DEV && typeof window !== 'undefined')
  Object.assign(window, {
    __motion: {
      hold() {
        frozen = true
        clock = 0
        born.clear()
        timers.length = 0
      },
      seek,
      release() {
        frozen = false
        for (const a of born.keys()) a.play()
        born.clear()
        timers.splice(0).forEach((t) => t.fn())
      },
    },
  })
