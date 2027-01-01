import { onLiteChange } from '../../../lib/liteMode'
import { FEED_REST_MS, onRenderGate, renderLive, requestSceneryFrame } from '../../../lib/renderGate'
import { onStrain, strained } from '../../../lib/strain'

/**
 * Один цикл requestAnimationFrame на все превью эффектов. Играют не больше CAP холстов:
 * окно эффекта и наведённая карточка — всегда, остальные видимые — по очереди
 * (сыгравшая петлю уступает ждущей и замирает на самом эффектном кадре).
 * Невидимые (IntersectionObserver) не рисуются, а пока едет лента — никакие: её кадр карточкам не отдаёт. Лёгкий режим и «меньше движения» —
 * только статичный кадр. Карточки рисуются 20 кадров в секунду (тик Minecraft), окно — с частотой экрана.
 */

export const CAP = 8
/** Сколько мс играет карточка, прежде чем уступить очередь (если очередь есть). */
const TURN = 2600

export interface Slot {
  readonly id: number
  readonly big: boolean
  readonly liveInLite: boolean
  loop: number
  peak: number
  visible: boolean
  hover: boolean
  playing: boolean
  /** Статичный кадр нарисован и ещё верен. */
  still: boolean
  start: number
  last: number
  waitSince: number
  render(t: number, now: number): void
}

export interface Candidate {
  id: number
  prio: boolean
  playing: boolean
  /** Отыграла свой ход. */
  done: boolean
  waitSince: number
}

/** Кто играет в этом кадре: приоритетные, потом незакончившие, потом ждущие дольше всех, потом отыгравшие. */
export function choosePlaying(list: readonly Candidate[], cap: number = CAP): Set<number> {
  const rank = (c: Candidate) => (c.prio ? 0 : c.playing && !c.done ? 1 : !c.playing ? 2 : 3)
  const sorted = [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? a.waitSince - b.waitSince : 0) || a.id - b.id)
  return new Set(sorted.slice(0, cap).map((c) => c.id))
}

const slots = new Map<Element, Slot>()
let nextId = 1
let raf = 0
let lastCards = 0
let lastTick = 0
let io: IntersectionObserver | null = null
let wired = false

const motionOff = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function invalidate() {
  for (const s of slots.values()) {
    s.still = false
    s.playing = false
  }
  wake()
}

function wire() {
  if (wired) return
  wired = true
  onRenderGate(() => (renderLive() ? wake() : rest()))
  onLiteChange(invalidate)
  onStrain(invalidate)
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', invalidate)
}

/** Кадры встали (окно спит): каждый холст замирает на самом эффектном кадре, а не на пустом месте петли. */
function rest() {
  const now = performance.now()
  for (const s of slots.values()) {
    if (!s.playing && s.still) continue
    s.playing = false
    s.render(s.peak, now)
    s.still = true
  }
}

function observer(): IntersectionObserver | null {
  if (io || typeof IntersectionObserver === 'undefined') return io
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = slots.get(e.target)
        if (!s) continue
        s.visible = e.isIntersecting
        if (!s.visible) s.playing = false
      }
      wake()
    },
    { rootMargin: '40px' },
  )
  return io
}

export function wake() {
  if (!raf && typeof requestAnimationFrame !== 'undefined') raf = requestSceneryFrame(tick)
}

function tick(now: number) {
  raf = 0
  // Лента остановилась: петля идёт с кадра, на котором замерла.
  const stood = now - lastTick
  lastTick = now
  if (stood >= FEED_REST_MS) for (const s of slots.values()) if (s.playing) s.start += stood
  if (!renderLive()) return
  const visible = [...slots.values()].filter((s) => s.visible)
  if (motionOff() || strained()) {
    for (const s of visible)
      if (!s.still) {
        s.playing = false
        s.render(s.peak, now)
        s.still = true
      }
    return
  }
  const turn = (s: Slot) => Math.max(TURN, s.loop)
  const lite = typeof document !== 'undefined' && document.documentElement.classList.contains('m-lite')
  const candidates = lite ? visible.filter((s) => s.liveInLite) : visible
  const pickSet = choosePlaying(
    candidates.map((s) => ({ id: s.id, prio: s.big || s.hover, playing: s.playing, done: s.playing && now - s.start >= turn(s), waitSince: s.waitSince })),
  )
  // Карточки рисуются в одном кадре все вместе, 20 раз в секунду: вразнобой каждый кадр экрана
  // что-то менялось, и страница перекомпоновывалась 60 раз в секунду (замер 01.12: GPU 25 %).
  const cardFrame = now - lastCards >= 48
  if (cardFrame) lastCards = now
  let any = false
  for (const s of visible) {
    const want = pickSet.has(s.id)
    if (want && !s.playing) {
      s.playing = true
      // соседние карточки не идут в ногу: каждая со своего места петли; наведённая и окно — с начала
      s.start = s.hover || s.big ? now : now - ((s.id * 431) % (s.loop || 2400))
      s.last = 0
    } else if (!want && s.playing) {
      s.playing = false
      s.waitSince = now
      s.still = false
    }
    if (!want) {
      if (!s.still) {
        s.render(s.peak, now)
        s.still = true
      }
      continue
    }
    any = true
    if (s.big || cardFrame) {
      s.last = now
      const el = now - s.start
      s.render(s.loop ? el % s.loop : el, now)
      s.still = false
    }
  }
  if (any) raf = requestSceneryFrame(tick)
}

export function addSlot(el: Element, big: boolean, loop: number, peak: number, render: Slot['render'], liveInLite = false): Slot {
  wire()
  const s: Slot = { id: nextId++, big, liveInLite, loop, peak, visible: !observer(), hover: false, playing: false, still: false, start: 0, last: 0, waitSince: 0, render }
  slots.set(el, s)
  // Первый кадр — сразу: новый холст прозрачен, и без кадров от окна карточка стояла пустой (23.12.2026, «Молния», «Ангел»).
  s.render(peak, performance.now())
  s.still = true
  observer()?.observe(el)
  wake()
  return s
}

export function removeSlot(el: Element) {
  slots.delete(el)
  io?.unobserve(el)
}

/** Наведение: петля с начала, вне очереди. */
export function hoverSlot(s: Slot, on: boolean) {
  s.hover = on
  if (on) s.playing = false
  wake()
}

/** Картинка изменилась (пришёл скин): перерисовать. */
export function refreshSlot(s: Slot) {
  s.still = false
  if (!s.playing) {
    s.render(s.peak, performance.now())
    s.still = true
  }
  wake()
}

/** Сколько холстов сейчас играет — для замера и тестов. */
export const playingCount = () => [...slots.values()].filter((s) => s.playing).length
