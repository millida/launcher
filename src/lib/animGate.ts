import { webkit } from './renderGate'

/**
 * WebKit (macOS, Linux) не отпускает движение, до которого дотронулся код. `animate()` и `getAnimations()` отдают объект, и
 * он живёт, пока у него есть линия времени, — даже доигравший, — а с ним его элемент и всё, что внутри. Каждый раздел
 * въезжает через `animate()`, поэтому ни один снятый экран из памяти не уходил: +1 ГБ за десять минут хождения
 * (25.12.2026, Chromium такого не делает). Здесь каждый выданный объект запоминается, и конченный теряет линию времени.
 *
 * Без линии времени события конца уже не будет, а «доиграло» браузер говорит раньше, чем шлёт событие. Поэтому движение
 * из `animate()` не трогаем, пока событие не пришло: иначе раздел ждал бы конца вечно.
 *
 * Вернуть как было: `keepAnimations` в ответе /launcher/promo или `m-keep-anim` = '1' на одном ПК.
 */
const SWEEP_MS = 2000
/** Срок вышел давно, а событие не пришло (элемент сняли, движение забыли на паузе): ждать больше нечего. */
const LATE_MS = 5000

interface Given {
  /** Вечный цикл: конца не будет, ждать нечего. */
  loop: boolean
  /** Доигравшее держит позу: пока элемент на странице, не трогаем. */
  pose: boolean
  /** Когда точно всё, по нашим часам: спросить само движение значит пересчитать стили страницы. */
  until: number
  /** Событие конца или отмены пришло, обработчики сработали. */
  told: boolean
}
const given = new Map<Animation, Given>()
let booked = false
let keep = false

const isCss = (a: Animation) => 'animationName' in a || 'transitionProperty' in a

function book() {
  if (booked) return
  booked = true
  setTimeout(sweep, SWEEP_MS)
}

function remember(a: Animation) {
  if (keep || given.has(a)) return
  const t = a.effect?.getComputedTiming()
  const end = Number(t?.endTime ?? 0)
  const until = performance.now() + end / Math.abs(a.playbackRate || 1) + LATE_MS
  const g: Given = { loop: end === Number.POSITIVE_INFINITY, pose: /forwards|both/.test(t?.fill ?? ''), until, told: false }
  given.set(a, g)
  if (!isCss(a)) {
    const told = () => void (g.told = true)
    a.addEventListener('finish', told)
    a.addEventListener('cancel', told)
  }
  book()
}

function over(a: Animation, g: Given, now: number): boolean {
  const el = (a.effect as KeyframeEffect | null)?.target
  if (!el) return true
  if (isCss(a)) {
    // Снятому элементу события CSS не приходят, ждать их некому.
    if (!el.isConnected) return true
    return 'transitionProperty' in a ? now > g.until : a.playState === 'idle'
  }
  if (g.loop) return !el.isConnected
  if (g.pose && el.isConnected) return false
  return g.told || (now > g.until && (!el.isConnected || a.playState === 'finished' || a.playState === 'idle'))
}

function free(a: Animation) {
  try {
    a.timeline = null
  } catch {
    // Старый WebKit линию времени снять не даёт: хватает и того, что движение забудет свой элемент.
    a.effect = null
  }
}

function sweep() {
  booked = false
  const now = performance.now()
  // Сначала спросить всех, потом менять: чтение после записи заставляло бы считать стили заново на каждом.
  const done = [...given].filter(([a, g]) => over(a, g, now))
  for (const [a] of done) {
    given.delete(a)
    free(a)
  }
  // У остальных конец впереди: без нового движения за ними никто бы не пришёл.
  for (const [a, g] of given) if (!g.loop && !(g.pose && g.told) && !isCss(a)) return book()
}

/** Выключатель: `true` — всё как в браузере, память снова растёт. */
export function keepAnimations(on: boolean) {
  keep = on
  if (on) given.clear()
}

/** Ставится до первого движения. Не в WebKit — ничего не меняет. */
export function releaseAnimations(on = webkit()) {
  if (!on || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return
  const animate = Element.prototype.animate
  Element.prototype.animate = function (...args) {
    const a = animate.apply(this, args)
    remember(a)
    return a
  }
  for (const proto of [Element.prototype, Document.prototype] as { getAnimations?: (...args: never[]) => Animation[] }[]) {
    const list = proto.getAnimations
    if (typeof list !== 'function') continue
    proto.getAnimations = function (this: unknown, ...args: never[]) {
      const all = list.apply(this, args)
      all.forEach(remember)
      return all
    }
  }
}

/** Только для тестов. */
export const _given = () => given.size
