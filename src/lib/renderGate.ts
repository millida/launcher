import { useSyncExternalStore } from 'react'
import { listenWindowVisibility } from '../ipc/events'
import { hasTauri, tauri } from '../ipc/tauri'
import { useGame } from '../state/game'

/**
 * Одна пауза для всей отрисовки лаунчера.
 *
 * Жалоба игрока 25.09.2026: «месяц назад 100+ FPS, сейчас не больше 50».
 * Окно лаунчера рисовало лобби (холст фона с искрами, 3D-персонажа, ник над
 * головой, CSS-анимации плиток) каждый кадр монитора и тогда, когда поверх шла
 * игра: убранное в трей окно для WebView2 остаётся «видимым», а фон и ник не
 * слушали даже blur. На встроенной видеокарте эти кадры забирает у игры.
 *
 * Тихо (ничего не анимируется), когда:
 *  - окно не видно: свёрнуто, в трее, вкладка скрыта;
 *  - идёт игра, а лаунчер не в фокусе — человек смотрит в игру.
 * Пока в лаунчере работают руками (фокус), он живой даже при запущенной игре:
 * Minecraft без фокуса сам сбрасывает частоту кадров.
 *
 * Без игры потеря фокуса сцену не останавливает — это решает каждый экран сам
 * (3D-персонаж останавливается и на blur). Исключение — Linux (blurQuiet): там без фокуса
 * тихо всегда, WebKitGTK иначе держит ~100% ядра. Вернулся фокус — всё возобновляется.
 */

interface GateState {
  hidden: boolean
  /** Окно показано нативно (трей прячет окно без visibilitychange). */
  shown: boolean
  focused: boolean
  game: boolean
  /** Глушить и без игры, когда окно без фокуса (Linux: WebKitGTK жжёт ядро, issues #36, #39; с 09.12.2026 — везде на ПК). */
  blurQuiet?: boolean
  /** Окно в фокусе, но к нему давно не прикасались: мышь, клавиши, колесо — молчат `IDLE_MS`. */
  idle?: boolean
}

/**
 * 09.12.2026: «Millida Test» 47 минут держал 111 % CPU на Mac, пока окно просто стояло открытым — лобби,
 * гирлянда, снег, огонёк и плитки рисовали каждый кадр и без фокуса, и в простое. Теперь окно без фокуса
 * молчит на всех ПК (раньше — только на Linux), а в фокусе засыпает через минуту без рук.
 */
export const IDLE_MS = 60_000

/** WebKitGTK (Linux): окно без фокуса не должно рисовать вовсе. */
export function isLinuxDesktop() {
  if (typeof navigator === 'undefined') return false
  return /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent)
}

const state: GateState = {
  hidden: typeof document !== 'undefined' ? document.hidden : false,
  shown: true,
  focused: typeof document !== 'undefined' ? document.hasFocus() || !hasTauri() : true,
  game: false,
  blurQuiet: isLinuxDesktop() || hasTauri(),
  idle: false,
}

export const quietFor = (s: GateState) => s.hidden || !s.shown || !!s.idle || ((s.game || !!s.blurQuiet) && !s.focused)

let quiet = quietFor(state)
const subs = new Set<() => void>()

function update(patch: Partial<GateState>) {
  Object.assign(state, patch)
  const next = quietFor(state)
  if (next === quiet) return
  quiet = next
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('m-quiet', quiet)
  if (!quiet) flushParked()
  subs.forEach((f) => f())
}

/**
 * Кадры анимаций — только пока окно живое. Каждый цикл на requestAnimationFrame (фон лобби, снег, огонёк,
 * витрины, 3D) в тишине паркуется и продолжается с того же места, когда окно оживает: так не нужно,
 * чтобы каждый экран помнил про паузу сам, и новый цикл не забудет её.
 */
const parked = new Map<number, FrameRequestCallback>()
/** Разбуженные кадры: хозяин помнит номер из тишины и отменять будет по нему. */
const woken = new Map<number, number>()
let parkedId = 1_000_000_000
let nativeRaf: ((cb: FrameRequestCallback) => number) | null = null
let nativeCancel: ((id: number) => void) | null = null

function flushParked() {
  if (!nativeRaf || !parked.size) return
  const cbs = [...parked]
  parked.clear()
  for (const [id, cb] of cbs) {
    woken.set(id, nativeRaf((t) => {
      woken.delete(id)
      cb(t)
    }))
  }
}

export function gateAnimationFrames(w: Window = window) {
  if (nativeRaf) return
  nativeRaf = w.requestAnimationFrame.bind(w)
  nativeCancel = w.cancelAnimationFrame.bind(w)
  w.requestAnimationFrame = (cb: FrameRequestCallback) => {
    if (!quiet) return nativeRaf!(cb)
    const id = ++parkedId
    parked.set(id, cb)
    return id
  }
  w.cancelAnimationFrame = (id: number) => {
    if (parked.delete(id)) return
    const real = woken.get(id)
    woken.delete(id)
    nativeCancel!(real ?? id)
  }
}

let last = Date.now()
/** Сколько окна никто не касался. Только читает часы: никого не будит и таймера не держит. */
export const untouchedMs = () => Date.now() - last

/** Руки на окне: любое касание будит, минута без них — тишина. */
function watchIdle() {
  last = Date.now()
  const touch = () => {
    last = Date.now()
    if (state.idle) update({ idle: false })
  }
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(ev, touch, { passive: true, capture: true })
  window.addEventListener('focus', touch)
  setInterval(() => {
    if (!state.idle && state.focused && Date.now() - last >= IDLE_MS) update({ idle: true })
  }, 5_000)
}

/** Можно ли сейчас рисовать анимацию. */
export const renderLive = () => !quiet

/** Подписка на смену «рисуем / тихо». Возвращает отписку. */
export function onRenderGate(cb: () => void): () => void {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}

/** Хук: true — рисуем, false — окно не видно или игра поверх. */
export function useRenderLive(): boolean {
  return useSyncExternalStore(onRenderGate, renderLive, renderLive)
}

let started = false

/** Вызывается один раз при старте окна лаунчера (не оверлея). */
export function initRenderGate() {
  if (started || typeof window === 'undefined') return
  started = true
  gateAnimationFrames()
  watchIdle()
  document.addEventListener('visibilitychange', () => update({ hidden: document.hidden }))
  window.addEventListener('focus', () => update({ focused: true }))
  window.addEventListener('blur', () => update({ focused: false }))
  update({ game: useGame.getState().list.length > 0 })
  useGame.subscribe((s) => update({ game: s.list.length > 0 }))
  void listenWindowVisibility((visible) => update({ shown: visible, focused: visible ? state.focused : false }))
  // Фокус самого окна: DOM-события WebView2 приходят не всегда, когда
  // фокус уходит в игру из соседнего процесса.
  const T = tauri()
  const w = T?.window?.getCurrentWindow() as unknown as
    | { onFocusChanged?: (h: (e: { payload: boolean }) => void) => Promise<() => void> }
    | undefined
  if (w?.onFocusChanged) void w.onFocusChanged((e) => update({ focused: !!e.payload })).catch(() => {})
}

/** Только для тестов: тишина без настоящего окна. */
export function _setQuietForTest(on: boolean) {
  update({ idle: on })
}

/** Только для тестов. */
export function _resetRenderGate(patch: Partial<GateState> = {}) {
  Object.assign(state, { hidden: false, shown: true, focused: true, game: false, blurQuiet: false, idle: false }, patch)
  quiet = quietFor(state)
}
