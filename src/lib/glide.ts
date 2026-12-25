import { feedMoving, requestSceneryFrame } from './renderGate'

/** Кадров не было дольше — это остановка: движение продолжается с места, а не прыгает в конец. */
const PAUSE_MS = 190
const FRAME_MS = 16
/** Кадров всё нет (окно закрыли) — столько ждём сверх хода и ставим в конец. */
const LATE_MS = 150

/**
 * Ход фигуры из позы в позу: `step` получает долю пути 0…1. Идёт её же кадрами, поэтому, пока едет лента, ждёт вместе
 * с ней: по часам он доехал бы вслепую, и фигура ожила бы уже в другой позе. Вернёт остановку на полпути.
 */
export function glide(ms: number, step: (u: number) => void): () => void {
  let passed = 0
  let last = performance.now()
  let raf = 0
  let late: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    cancelAnimationFrame(raf)
    clearTimeout(late)
  }
  const frame = () => {
    const now = performance.now()
    passed += now - last > PAUSE_MS ? FRAME_MS : now - last
    last = now
    const u = Math.min(1, passed / ms)
    if (u < 1) raf = requestSceneryFrame(frame)
    else clearTimeout(late)
    step(u)
  }
  const finish = () => {
    if (feedMoving() || performance.now() - last < LATE_MS) return wait()
    stop()
    step(1)
  }
  const wait = () => void (late = setTimeout(finish, ms + LATE_MS))
  wait()
  raf = requestSceneryFrame(frame)
  return stop
}
