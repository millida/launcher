import { liteOn } from '../lib/liteMode'
import { hydratePrefs, readPref, writePref } from '../lib/prefs'

/**
 * Сколько движения:
 *  full — всё;
 *  calm — перелёты остаются, но строки не идут ступенькой, волна стоит;
 *  off  — только проявление за 100 мс.
 * Игрок выбирает в «Настройки → Вид»; на выборе «Полные» слабый ПК спускается сам: по железу сразу,
 * по кадрам — после двух рваных переходов подряд (meter.ts).
 */
export type Level = 'full' | 'calm' | 'off'
export const LEVELS: readonly Level[] = ['full', 'calm', 'off']
export const LEVEL_KEY = 'm-motion'

const LOW: Record<Level, number> = { full: 0, calm: 1, off: 2 }
const lower = (a: Level, b: Level): Level => (LOW[a] >= LOW[b] ? a : b)

let picked: Level = 'full'
let forced: Level = 'full'
let now: Level = 'full'
const subs = new Set<(l: Level) => void>()
const pickSubs = new Set<() => void>()

const osCalm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const parseLevel = (v: string | null | undefined): Level => (v === 'calm' || v === 'off' ? v : 'full')

export function motionLevel(): Level {
  return now
}
/**
 * Растёт ли плитка под мышью и геймпадом. Рост — один слой видеокарты, он дёшев, поэтому рваные кадры и слабый ПК его не снимают:
 * на загруженном компьютере подскок пропадал до конца сеанса (владелец 26.12.2026: «почему пропал?»). Снимает только сам человек.
 */
export const growOn = (): boolean => picked === 'full' && !osCalm()
export const pickedLevel = (): Level => picked
export function onPicked(f: () => void): () => void {
  pickSubs.add(f)
  return () => void pickSubs.delete(f)
}

export function syncLevel(): void {
  const next = lower(picked, lower(forced, osCalm() || liteOn() ? 'calm' : 'full'))
  document.documentElement.setAttribute('data-motion', next)
  document.documentElement.toggleAttribute('data-grow', growOn())
  if (next === now) return
  now = next
  subs.forEach((f) => f(next))
}

export function setLevel(l: Level): void {
  picked = l
  // Человек выбрал сам — прошлый автоматический спуск снят, замер начнётся заново.
  forced = 'full'
  writePref(LEVEL_KEY, l)
  syncLevel()
  pickSubs.forEach((f) => f())
}

/** Замер увидел рваные кадры: на уровень ниже до конца сеанса, выбор игрока не трогаем. */
export function stepDown(): void {
  forced = now === 'full' ? 'calm' : 'off'
  syncLevel()
}

export function onLevel(f: (l: Level) => void): () => void {
  subs.add(f)
  return () => void subs.delete(f)
}

export function initLevel(): void {
  const read = () => {
    picked = parseLevel(readPref(LEVEL_KEY, 'full'))
    syncLevel()
    pickSubs.forEach((f) => f())
  }
  read()
  // Копия настроек на диске главнее памяти вебвью и приходит чуть позже.
  void hydratePrefs().then(read)
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', syncLevel)
  new MutationObserver(syncLevel).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}
