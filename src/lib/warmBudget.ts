/**
 * Суточный запас фоновой загрузки моделей. Сервер отдаёт игроку 900 моделей в сутки; загрузка заранее берёт
 * не больше трёхсот, остальное — на примерку по наведению. Счёт переживает перезапуск лаунчера.
 */
export const WARM_PER_DAY = 300
const KEY = 'warm-models'

const today = (now: number) => Math.floor(now / 86_400_000)

function spent(day: number): number {
  try {
    const [was, n] = (localStorage.getItem(KEY) ?? '').split(':').map(Number)
    return was === day && n! > 0 ? n! : 0
  } catch {
    return session
  }
}

/** Без хранилища счёт ведётся за сеанс. */
let session = 0

/** Взять одну модель из запаса; false — на сегодня хватит. */
export function spendWarm(now = Date.now()): boolean {
  const day = today(now)
  const n = spent(day)
  if (n >= WARM_PER_DAY) return false
  session = n + 1
  try {
    localStorage.setItem(KEY, day + ':' + (n + 1))
  } catch {
    // Хранилище закрыто: остаётся счёт за сеанс.
  }
  return true
}
