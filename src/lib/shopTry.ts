import { flushSync } from 'react-dom'
import { whenIdle } from './idle'
import { afterFrame } from './near'
import { scrollRoot } from './scrollRoot'
import type { Rarity } from './rubies'

/**
 * Нажатие на вещь в ленте магазина просит примерить её. Слушает гардероб, где рядом с
 * лентой стоит фигура игрока. Экран гардероба живёт и скрытым, поэтому слушатель берётся
 * за дело, только пока гардероб на виду: иначе на экране рубинов нажатие уходило в пустоту.
 */
/** Вернул true — вещь примерили, окно покупки не нужно; false — слушатель не взялся (экран не виден, вещи нет в каталоге). */
type Listener = (code: string) => boolean
const listeners = new Set<Listener>()

export function onTryRequest(fn: Listener): () => void {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** Истина, если гардероб взялся примерить: тогда окно покупки открывать не нужно. */
export function requestTry(code: string): boolean {
  let handled = false
  for (const fn of listeners) if (fn(code)) handled = true
  return handled
}

/** Наведение мыши на вещь в ленте магазина: гардероб ненадолго ставит её на фигуру. null — мышь ушла. */
/** tone — цвет сета или редкости для фона за персонажем; без него фигура берёт редкость вещи. */
type HoverListener = (code: string | string[] | null, tone?: string, replay?: boolean) => void
const hovers = new Set<HoverListener>()
export function onHoverTry(fn: HoverListener): () => void {
  hovers.add(fn)
  // Фигура встаёт на экран позже плашки подарка: вещь покоя она получает сразу, а не со следующего движения мыши.
  if (resting && !hovering) fn(resting)
  return () => void hovers.delete(fn)
}
/**
 * Момент покупки: примерка снимается вся, даже закреплённый набор, и мышь над карточками фигуру не переодевает — вещи ещё
 * летят к ней. Отпустили — фигура возвращается к тому, что было закреплено.
 */
let held = false
export function holdTry(on: boolean): void {
  if (held === on) return
  clearTimeout(leaving)
  held = on
  if (on) for (const fn of hovers) fn(null)
  else hoverTry(null)
}
export function hoverTry(code: string | string[] | null, tone?: string, replay = false): void {
  clearTimeout(leaving)
  if (held) return
  hovering = code !== null
  // Закреплённый набор: мышь ушла с вещи — фигура возвращается к нему, а не к надетому.
  if (code === null && pinned) {
    code = pinned.code
    tone = pinned.tone
  } else if (code === null) code = resting
  for (const fn of hovers) fn(code, tone, replay)
}
// DEV: ручной показ набора/вещей на фигуре из консоли и скрипта проверки наборов.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __hoverTry: typeof hoverTry }).__hoverTry = hoverTry
let pinned: { code: string | string[]; tone?: string } | null = null
/** Закрепить примерку (выбранный набор): наведение на вещь временно меняет её, уход мыши возвращает набор. null — снять. */
export function pinTry(code: string | string[] | null, tone?: string): void {
  pinned = code && code.length ? { code, tone } : null
  hoverTry(pinned ? pinned.code : null, tone)
  hovering = false
}
/** Под мышью сейчас вещь ленты: вещь покоя её не перебивает. */
let hovering = false
let resting: string | null = null
/** Вещь покоя: стоит на фигуре, пока ничего не наведено и не закреплено (подарок новичку). null — снять. */
export function restTry(code: string | null): void {
  if (resting === code) return
  resting = code
  if (!hovering && !pinned) for (const fn of hovers) fn(resting)
}
/** Код для примерки: у вещи с расцветкой — «КОД~имя», иначе голый код (каталог знает вещь с расцветками только так). */
export const tryCode = (item: { code: string; variant?: string }): string => (item.variant && item.code.indexOf('~') < 0 ? item.code + '~' + item.variant : item.code)

/** Эффект визуалов (убийство, аура…) на фигуре: холст эффекта поверх персонажа. null — мышь ушла. */
export type FxTry = { kind: string; style: string; rarity?: Rarity } | null
const fxHovers = new Set<(fx: FxTry) => void>()
export function onHoverFx(fn: (fx: FxTry) => void): () => void {
  fxHovers.add(fn)
  return () => void fxHovers.delete(fn)
}
export function hoverFx(fx: FxTry): void {
  for (const fn of fxHovers) fn(fx)
}

/** Скин на фигуре при наведении на карточку скина. null — мышь ушла. */
export type SkinTry = { url: string; slim: boolean } | null
const skinHovers = new Set<(s: SkinTry) => void>()
export function onHoverSkin(fn: (s: SkinTry) => void): () => void {
  skinHovers.add(fn)
  return () => void skinHovers.delete(fn)
}
export function hoverSkin(s: SkinTry): void {
  clearTimeout(leaving)
  for (const fn of skinHovers) fn(s)
}

// Рука на карточке: наведение и нажатие одевают фигуру в том же событии мыши, а не после очереди обновлений —
// иначе на слабом ПК вещь появлялась через 250–300 мс (замер 23.12.2026). Пока лента листается, карточки сами
// проезжают под мышью, и фигура их не примеряет: каждая примерка — это сборка модели посреди прокрутки (24.12.2026).
// Лента встала — надевается та, что осталась под рукой.
const SCROLL_CALM_MS = 150
let scrolledAt = -SCROLL_CALM_MS
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('scroll', () => (scrolledAt = performance.now()), { capture: true, passive: true })
const calmIn = () => scrolledAt + SCROLL_CALM_MS - performance.now()
let next: (() => void) | null = null
let still: ReturnType<typeof setTimeout> | undefined
function whenStill(act: () => void): void {
  next = act
  still ??= setTimeout(settle, Math.max(0, calmIn()))
}
function settle(): void {
  still = undefined
  const act = next
  if (!act) return
  if (calmIn() > 0) return whenStill(act)
  next = null
  act()
}
/** Мышь перешла с карточки на карточку через просвет: фигура не раздевается на эти миллисекунды. */
const LEAVE_MS = 90
let leaving: ReturnType<typeof setTimeout> | undefined
export function tryNow(show: () => void): void {
  clearTimeout(leaving)
  if (calmIn() > 0) return whenStill(show)
  next = null
  flushSync(show)
}
export function tryAway(hide: () => void): void {
  clearTimeout(leaving)
  leaving = setTimeout(() => (calmIn() > 0 ? whenStill(hide) : ((next = null), hide())), LEAVE_MS)
}

// Предзагрузка: вещи карточек на экране заранее встают в память (кеш общий с примеркой), поэтому наведение одевает
// фигуру сразу. Пролистанные мимо не качают ничего (23.12.2026: прокрутка каталога до конца тянула модели всех 900
// вещей): карточка ждёт DWELL_MS, а ушедшая с экрана выходит из очереди. Пачками, в простое.
const DWELL_MS = 300
const BATCH = 5
const BATCH_MS = 4000
const AHEAD = '240px 0px'
const warmed = new Set<string>()
const queue = new Set<string>()
const watched = new WeakMap<Element, string>()
const dwell = new WeakMap<Element, ReturnType<typeof setTimeout>>()
const sights = new Map<Element | null, IntersectionObserver>()
let pumping = false
function pump() {
  if (pumping || !queue.size) return
  pumping = true
  whenIdle(
    () => {
      const batch = [...queue].slice(0, BATCH)
      for (const code of batch) {
        queue.delete(code)
        warmed.add(code)
      }
      void import('./wearPrefetch')
        // Зависший запрос не держит остальную очередь.
        .then((m) => Promise.race([m.warmWear(batch), new Promise<void>((ok) => setTimeout(ok, BATCH_MS))]))
        // Сорвалось — вещь скачается по наведению, а карточка при следующем показе попросит снова.
        .catch(() => batch.forEach((code) => warmed.delete(code)))
        .then(() => {
          pumping = false
          pump()
        })
    },
    120,
    1500,
  )
}
export function prefetchTry(code: string): void {
  if (warmed.has(code)) return
  queue.add(code)
  pump()
}
const codesOf = (el: Element) => (watched.get(el) ?? '').split(',').filter(Boolean)
function sight(root: Element | null): IntersectionObserver {
  const was = sights.get(root)
  if (was) return was
  // Экраны лаунчера пересоздаются: наблюдатель снятого со страницы экрана не держим.
  for (const [old, io] of sights)
    if (old && !old.isConnected) {
      io.disconnect()
      sights.delete(old)
    }
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        const card = e.target
        clearTimeout(dwell.get(card))
        if (!e.isIntersecting) {
          for (const code of codesOf(card)) queue.delete(code)
          continue
        }
        dwell.set(
          card,
          setTimeout(() => card.isConnected && codesOf(card).forEach(prefetchTry), DWELL_MS),
        )
      }
    },
    { root, rootMargin: AHEAD },
  )
  sights.set(root, io)
  return io
}
function watch(el: Element | null, code: string | string[]) {
  if (!el || typeof IntersectionObserver === 'undefined') return
  const list = Array.isArray(code) ? code.join(',') : code
  if (watched.get(el) === list) return
  watched.set(el, list)
  afterFrame(() => el.isConnected && sight(scrollRoot(el)).observe(el))
}

/** Свойства плитки магазина: только настоящая мышь, касание примерку по наведению не включает. */
export const hoverTryProps = (code: string | string[], tone?: string) => ({
  ref: (el: Element | null) => watch(el, code),
  onPointerEnter: (e: { pointerType: string }) => e.pointerType === 'mouse' && tryNow(() => hoverTry(code, tone)),
  onPointerLeave: (e: { pointerType: string }) => e.pointerType === 'mouse' && tryAway(() => hoverTry(null)),
})
