import { useSyncExternalStore } from 'react'
import { liteVerdict, perfOverride, weakVerdict, webviewGpu, type LiteInput } from './deviceTier'
import { gpuLite, onGpuLite } from './gpuLite'
import { slowLite } from './slowLite'
import { cachedHardware, learnHardware } from './hardwareHint'
import { hasTauri } from '../ipc/tauri'
import { whenIdle } from './idle'
import { useGame } from '../state/game'

/**
 * Лёгкий режим интерфейса (26.10.2026). Класс `m-lite` на <html> включает
 * styles/13-lite.css: без стекла (backdrop-filter), без бесконечных украшательских
 * анимаций; видеофоны и живая обложка Arcania заменяются картинкой. Решает железо
 * (по данным ядра: ≤6 ГБ, ≤2 физических ядра, а на Linux/WebKitGTK — ≤4, нет
 * аппаратной или слабая видеокарта, упавший WebGL) заранее, до первых тормозов,
 * ручной выбор в настройках («Авто / Полное / Слабый ПК») главнее.
 * Пока идёт игра, режим тоже лёгкий (20.12.2026): снег, волна лобби и танец персонажа не делят видеокарту с игрой,
 * даже когда лаунчер открыт рядом и в фокусе. «Полное» в настройках главнее и тут.
 */

export const LITE_CLASS = 'm-lite'

const nav = (): Navigator & { deviceMemory?: number } =>
  (typeof navigator === 'undefined' ? {} : navigator) as Navigator & { deviceMemory?: number }

const input = (): LiteInput => ({
  deviceMemory: nav().deviceMemory,
  hardwareConcurrency: nav().hardwareConcurrency,
  forced: perfOverride(),
  gpuLite: gpuLite(),
  slowLite: slowLite(),
  gpu: webviewGpu(),
  hw: cachedHardware(),
  game: gameOn,
})

/** Лёгкий ли режим сейчас — по железу, ручному выбору и упавшему WebGL. */
export function liteOn(): boolean {
  return liteVerdict(input())
}

/** Слабый ПК в узком смысле (≤6 ГБ, ≤2 физических ядра, программная графика, упавший WebGL): три-D не грузим вообще. */
export function weakOn(): boolean {
  return weakVerdict(input())
}

const subs = new Set<() => void>()
let on = false
/** Идёт ли игра; ставит подписка из initLiteMode, а не чтение стора при загрузке модуля (viewPrefs зовёт liteOn сразу). */
let gameOn = false
let started = false

/** Подписка на смену режима (настройка «Графика», упавший WebGL). */
export function onLiteChange(cb: () => void): () => void {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}

function apply() {
  const next = liteOn()
  if (next === on) return
  on = next
  document.documentElement.classList.toggle(LITE_CLASS, on)
  subs.forEach((f) => f())
}

/** Ставит класс до первого кадра и следит за сменой настройки. Один раз на окно. */
export function initLiteMode(): void {
  if (started || typeof document === 'undefined') return
  started = true
  apply()
  // Настройка «Графика» шлёт это событие (state/viewPrefs); имя видеокарты приходит от первой сцены WebGL.
  window.addEventListener('m-view-prefs', apply)
  onGpuLite(apply)
  const followGame = (s: { list: unknown[] }) => {
    gameOn = s.list.length > 0
    apply()
  }
  followGame(useGame.getState())
  useGame.subscribe(followGame)
  // Первый запуск на этом ПК: железа в памяти ещё нет — спрашиваем ядро в простое и пересчитываем.
  // Уже знакомый ПК освежает сведения без спешки (сменили видеокарту).
  if (hasTauri()) whenIdle(() => void learnHardware().then(apply), cachedHardware() ? 5000 : 300)
}

/** Хук: перерисоваться, когда лёгкий режим включился или выключился. */
export function useLiteMode(): boolean {
  return useSyncExternalStore(onLiteChange, () => on, () => on)
}
