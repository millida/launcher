import { useEffect, useState } from 'react'
import { currentDeviceTier } from './deviceTier'
import { whenIdle } from './idle'

/*
 * Когда можно грузить three.js (≈735 КБ) и собирать WebGL-сцену. Правило (26.10.2026):
 *  - слабый ПК (≤4 ГБ, ≤2 ядра, программная графика, упавший WebGL, «Слабый ПК» в настройках) — никогда;
 *    встроенная видеокарта под это не подпадает: персонаж есть, но после простоя, а стекло режет лёгкий режим;
 *  - иначе — после простоя окна, а не вместе с экраном: экран успевает нарисоваться с картинкой.
 * 04.11.2026 («персонаж стоит статично 2–3 секунды на запуске»): тишина по силе ПК — сильный ждёт
 * только первый кадр экрана, средний — короткую паузу, слабый — как прежде.
 */

/** Тишина перед первой загрузкой three.js, мс. */
export const QUIET_FIRST_MS = 900
/** То же на ПК среднего уровня (lib/deviceTier); сильный ждёт только первый кадр экрана. */
export const QUIET_FIRST_MID_MS = 250
/** Дольше этого не ждём тишины: на нагруженном экране 3D всё равно приходит. */
export const MAX_WAIT_MS = 5000
/** То же, когда код уже разобран: ждём только свободный кадр. */
export const QUIET_RETURN_MS = 250
/**
 * The figure the player is looking at waits so long at most, however busy the window is. Quiet never came in the shop: every
 * scroll and every heavy card starts the count anew, and a 144 Hz screen has no 8 ms free in a frame at all, so the hero stood
 * flat for the whole MAX_WAIT_MS (29.12.2026, an RTX 5060: ten seconds with the clothes).
 */
export const WAITED_MAX_MS = 1000

let loaded = false
let firstIdle: Promise<void> | null = null

/**
 * The character is always 3D (owner, 10.11.2026): players took the flat 2D stand-in for a broken launcher.
 * A weak PC still waits the longest quiet before the scene (firstQuietMs), so the screen draws first.
 */
export const lobby3dAllowed = () => true

/** Первая 3D-сцена показана: дальше код в памяти, ждать тишину долго не нужно. */
export const mark3dLoaded = () => {
  loaded = true
}

/** Разрешится `true` после простоя (общему для всех, кто ждёт), `false` — если 3D здесь не положен. */
export function idle3d(): Promise<boolean> {
  if (!lobby3dAllowed()) return Promise.resolve(false)
  if (loaded) return Promise.resolve(true)
  if (!firstIdle) firstIdle = new Promise((res) => void whenIdle(res, QUIET_FIRST_MS, MAX_WAIT_MS))
  return firstIdle.then(() => lobby3dAllowed())
}

/** Сколько тишины ждать перед первой сценой на этом ПК; null — только первый кадр экрана. */
export function firstQuietMs(tier = currentDeviceTier()): number | null {
  if (tier === 'high') return null
  return tier === 'mid' ? QUIET_FIRST_MID_MS : QUIET_FIRST_MS
}

/** Сколько тишины ждать перед загрузкой кода 3D; null — первый кадр лобби. На слабом уровне разбор three.js не должен лечь на открытие лобби. */
export function preloadQuietMs(tier = currentDeviceTier()): number | null {
  return tier === 'low' ? QUIET_FIRST_MS : null
}

/** Вызвать после того, как экран нарисовал первый кадр (кадр, и задача за ним). Возвращает отмену. */
function afterFirstFrame(cb: () => void): () => void {
  let timer = 0
  const raf = requestAnimationFrame(() => {
    timer = window.setTimeout(cb, 0)
  })
  return () => {
    cancelAnimationFrame(raf)
    window.clearTimeout(timer)
  }
}

/** Хук: `true`, когда пора монтировать 3D-сцену (после простоя). `waited` — на неё сейчас смотрят: тишины не ждём. */
export function useIdle3d(active: boolean, waited = false): boolean {
  const allowed = lobby3dAllowed()
  const [want, setWant] = useState(false)
  useEffect(() => {
    if (!allowed || want || !active) return
    const go = () => setWant(true)
    if (loaded && waited) {
      // The screen itself goes first: its own frames are over by then.
      const timer = window.setTimeout(go, QUIET_RETURN_MS)
      return () => window.clearTimeout(timer)
    }
    if (loaded) return whenIdle(go, QUIET_RETURN_MS, MAX_WAIT_MS)
    const quiet = firstQuietMs()
    return quiet === null ? afterFirstFrame(go) : whenIdle(go, quiet, waited ? WAITED_MAX_MS : MAX_WAIT_MS)
  }, [allowed, want, active, waited])
  return allowed && want
}
