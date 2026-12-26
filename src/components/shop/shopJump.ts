import { useEffect, type RefObject } from 'react'
import { scrollRoot } from '../../lib/scrollRoot'
import { useShopTab } from '../../state/shopTab'
import { MOUNTED_EVENT, MOUNT_EVENT } from './LazyGate'
import { steadySection } from './sectionSpy'
import { catAnchor, ITEM_CATEGORIES, SHOP_ANCHORS, SKIN_ANCHORS } from './wardrobeLayout'

/**
 * Прыжок к разделу ленты и раздел под полосой (владелец 23.12.2026: «я нажал — она должна за мной следовать»).
 * Лента едет к разделу и держит его под полосой, пока выше догружаются ленивые блоки: цель считается заново на
 * каждом кадре и при каждой смене высоты. Игрок сам взялся за ленту — больше не двигаем.
 */
const HUMAN = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const
const GLIDE = 340
const HOLD = 20_000
const SETTLE = 90

/** Идущий прыжок: `stop` отпускает ленту, `lit` — его раздел есть в полосе, и кнопка горит сразу. */
let held: { stop: () => void; lit: boolean } | null = null
export const dropJump = () => held?.stop()
const LIT = new Set<string>([...SHOP_ANCHORS.map(({ id }) => id), ...ITEM_CATEGORIES.map(({ id }) => catAnchor(id)), ...SKIN_ANCHORS.map(({ id }) => id)])

const feedOf = () => document.querySelector<HTMLElement>('#s-rubies .shc-feed')
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('m-lite')

/** Запас под последним разделом: короткому разделу иначе не доехать до полосы. Виден только после прыжка к нему. */
const tailOf = (feed: HTMLElement) => parseFloat(feed.style.paddingBottom) || 0
function setTail(feed: HTMLElement, px: number) {
  if (Math.abs(tailOf(feed) - px) >= 1) feed.style.paddingBottom = px > 0 ? px + 'px' : ''
}
/** Прокрутка, при которой раздел стоит ровно под полосой. */
const goalOf = (el: HTMLElement, box: HTMLElement) =>
  Math.max(0, box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0))

/** Полоса уже стоит, а раздела в ленте ещё нет (магазин только открыли): кнопка горит, прыжок ждёт раздел. Раньше нажатие терялось. */
function awaitSection(find: () => HTMLElement | null, id: string, lit: boolean) {
  const stop = () => {
    if (held?.stop !== stop) return
    held = null
    window.clearInterval(poll)
    for (const name of HUMAN) window.removeEventListener(name, stop, true)
  }
  const born = performance.now()
  const poll = window.setInterval(() => {
    if (!find()) return void (performance.now() - born > HOLD && stop())
    stop()
    jumpToSection(find, id)
  }, 60)
  held = { stop, lit }
  for (const name of HUMAN) window.addEventListener(name, stop, { capture: true, passive: true })
}

export function jumpToSection(find: () => HTMLElement | null, id: string) {
  dropJump()
  const feed = feedOf()
  const box = feed && scrollRoot(feed)
  // Витрина без ленты (вход не выполнен, сбой): прокручиваем обычным путём.
  if (!feed || !box) return void find()?.scrollIntoView({ block: 'start' })
  const lit = LIT.has(id)
  if (lit) useShopTab.getState().setAt(id)
  if (!find()) return awaitSection(find, id, lit)
  const goal = () => {
    const el = find()
    if (!el) return null
    const y = goalOf(el, box)
    setTail(feed, Math.max(0, Math.ceil(y - (box.scrollHeight - tailOf(feed) - box.clientHeight))))
    return y
  }
  // Браузер сам держит на месте то, что было на экране до смонтированного раздела, и увозит ленту от цели.
  box.style.setProperty('overflow-anchor', 'none')
  let left = 0
  const born = performance.now()
  const step = () => {
    const y = goal()
    if (y === null) return
    const k = Math.min(1, (performance.now() - born) / GLIDE)
    const top = y - left * (1 - k) ** 3
    if (Math.abs(box.scrollTop - top) >= 0.5) box.scrollTop = top
  }
  const start = goal()
  if (start === null) return
  // Далёкий раздел: последний экран пути лента едет, остальное — сразу.
  const far = box.clientHeight * 0.9
  left = calm() ? 0 : Math.max(-far, Math.min(far, start - box.scrollTop))
  step()
  const glide = window.setInterval(() => {
    step()
    if (performance.now() - born >= GLIDE) window.clearInterval(glide)
  }, 1000 / 90)
  const seen = new ResizeObserver(step)
  seen.observe(feed)
  window.addEventListener(MOUNTED_EVENT, step)
  const stop = () => {
    if (held?.stop !== stop) return
    held = null
    window.clearInterval(glide)
    window.clearTimeout(over)
    seen.disconnect()
    box.style.removeProperty('overflow-anchor')
    window.removeEventListener(MOUNTED_EVENT, step)
    for (const name of HUMAN) window.removeEventListener(name, stop, true)
  }
  const over = window.setTimeout(stop, HOLD)
  held = { stop, lit }
  for (const name of HUMAN) window.addEventListener(name, stop, { capture: true, passive: true })
  window.dispatchEvent(new CustomEvent(MOUNT_EVENT, { detail: id }))
}

/** Прыжок по кнопке полосы. */
export const jumpTo = (id: string) => jumpToSection(() => document.querySelector<HTMLElement>(`#s-rubies [id="${id}"]`), id)

/** Пока игрок листает, `at` — раздел под полосой `bar`. `ids` — разделы в порядке ленты. */
export function useSectionSpy(bar: RefObject<HTMLElement | null>, ids: string) {
  useEffect(() => {
    const feed = feedOf()
    const box = feed && scrollRoot(feed)
    const line = bar.current
    if (!feed || !box || !line) return
    let next = ''
    let wait = 0
    let first = true
    // Места разделов меняет вёрстка, а не прокрутка: меряем их, когда лента изменила высоту, а не на каждое её движение.
    let have: string[] = []
    let tops: number[] = []
    const measure = () => {
      const under = line.getBoundingClientRect().bottom
      const pos = box.scrollTop
      have = []
      tops = []
      for (const id of ids.split(',')) {
        const el = feed.querySelector(`[id="${id}"]`)
        if (!el) continue
        have.push(id)
        tops.push(pos + el.getBoundingClientRect().top - under)
      }
      read()
    }
    const read = () => {
      if (held?.lit) return void (next = '')
      const tail = tailOf(feed)
      const pos = box.scrollTop
      // Запас под последним разделом уходит, как только он ниже экрана.
      if (tail && !held) setTail(feed, Math.min(tail, Math.max(0, Math.ceil(pos - (box.scrollHeight - tail - box.clientHeight)))))
      if (!have.length) return
      const id = have[steadySection(tops, pos, box.scrollHeight - box.clientHeight, Math.min(180, box.clientHeight / 4), have.indexOf(next || useShopTab.getState().at))]!
      // Быстрая прокрутка пролетает по пять разделов за секунду: кнопка загорается, когда лента задержалась на разделе.
      if (id === next) return
      next = id
      window.clearTimeout(wait)
      wait = window.setTimeout(() => {
        if (!held?.lit && useShopTab.getState().at !== id) useShopTab.getState().setAt(id)
      }, first ? 0 : SETTLE)
      first = false
    }
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(feed)
    seen.observe(box)
    box.addEventListener('scroll', read, { passive: true })
    window.addEventListener(MOUNTED_EVENT, measure)
    return () => {
      window.clearTimeout(wait)
      seen.disconnect()
      box.removeEventListener('scroll', read)
      window.removeEventListener(MOUNTED_EVENT, measure)
    }
  }, [bar, ids])
}
