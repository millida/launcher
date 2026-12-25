/**
 * Окно не успевает рисовать: видеокарту забрала игра или другая программа, или ПК слабее, чем говорит железо. Считаются
 * настоящие кадры окна (lib/renderGate), а не паузы кода: код в это время свободен, и ни longtask, ни сторож
 * stutter.ts этого не видят (25.12.2026, WebKit: 6–10 кадров в секунду при пустом главном потоке).
 *
 * Дольше трёх секунд ниже 30 — окно снимает с себя лишнее: живой фон, снег, эффекты на карточках стоят, герой рисуется в
 * одну точку на пиксель и без искр. Полегчало — возвращает, но не чаще раза в минуту, а если зря — ждёт вдвое дольше.
 * Насовсем лёгкий режим включают не здесь, а в deviceTier и slowLite.
 */
/** Чуть ниже 30: в режиме экономии macOS сама держит окно ровно на 30 кадрах. */
export const STRAIN_FPS = 28
export const STRAIN_MS = 3000
export const EASE_FPS = 50
export const EASE_MS = 5000
export const EASE_WAIT_MS = 60_000
export const EASE_WAIT_MAX_MS = 16 * 60_000
/** Просело так скоро после возврата — вернули зря. */
export const RELAPSE_MS = 20_000
/** Между кадрами прошло больше — окно стояло, а не тормозило; старый счёт больше ничего не значит. */
const STOOD_MS = 1000
const STALE_MS = 15_000

/** Счёт кадров. `frame` получает длину кадра и время; ответ — новое состояние, если оно сменилось. */
export function strainWatch() {
  let on = false
  let sum = 0
  let n = 0
  let seenAt = 0
  let since = Number.NEGATIVE_INFINITY
  let easedAt = Number.NEGATIVE_INFINITY
  let wait = EASE_WAIT_MS
  let closed: number | null = null
  return {
    /** Кадров в секунду за отрезок, который закрыл последний кадр; нет — отрезок ещё идёт. */
    closed: () => closed,
    frame(dt: number, now: number): boolean | null {
      closed = null
      if (dt > STOOD_MS || now - seenAt > STALE_MS) sum = n = 0
      seenAt = now
      if (dt > STOOD_MS) return null
      sum += dt
      n += 1
      if (sum < (on ? EASE_MS : STRAIN_MS)) return null
      const fps = (closed = (n * 1000) / sum)
      sum = n = 0
      if (!on && fps < STRAIN_FPS) {
        wait = now - easedAt < RELAPSE_MS ? Math.min(wait * 2, EASE_WAIT_MAX_MS) : EASE_WAIT_MS
        since = now
        return (on = true)
      }
      if (on && fps >= EASE_FPS && now - since >= wait) {
        easedAt = now
        return (on = false)
      }
      return null
    },
  }
}

let watch = strainWatch()
let now_ = false
const subs = new Set<(on: boolean) => void>()

/** Окно сейчас не успевает: лишнее стоит. */
export const strained = () => now_

export function onStrain(cb: (on: boolean) => void): () => void {
  subs.add(cb)
  return () => void subs.delete(cb)
}

export function frameSeen(dt: number, now: number): void {
  const next = watch.frame(dt, now)
  const fps = watch.closed()
  if (next !== null) {
    setStrain(next)
    tell(next ? 'on' : 'off', fps, now - onAt)
    if (next) onAt = now
    untold = next
  } else if (untold && fps !== null) {
    untold = false
    tell('after', fps, now - onAt)
  }
}

/** Помогло ли, на каких видеокартах и вернулось ли — видно только у игроков. Трёх разгрузок за сеанс хватит. */
const TELLS = 9
let told = 0
let onAt = 0
let untold = false
function tell(step: 'on' | 'after' | 'off', fps: number | null, ms: number): void {
  if (told >= TELLS) return
  told += 1
  void import('./strainReport').then((m) => m.reportStrain(step, fps ?? 0, step === 'on' ? 0 : ms)).catch(() => undefined)
}

function setStrain(on: boolean): void {
  if (on === now_) return
  now_ = on
  for (const f of [...subs]) f(on)
}

/** Только для тестов и замеров. */
export function _setStrainForTest(on: boolean): void {
  watch = strainWatch()
  setStrain(on)
}
