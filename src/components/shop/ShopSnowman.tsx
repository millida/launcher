import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { useFestive } from '../../lib/festiveStore'
import { festiveNow, seasonEnd } from '../../lib/festive'
import { useDaily } from '../../state/daily'
import { eventLeft } from '../daily/track'
import { useCountdown } from '../daily/useCountdown'
import { useOffscreenPause } from './useOffscreen'
import { useSnowSlots } from './snowSlot'
import { useT } from '../../i18n'
import '../../styles/pixel/ny-shop.css'

const url = (name: string, size: '1x' | '2x') => '/ny-shop/' + name + '@' + size + '.webp'

function Layer({ name, onError }: { name: string; onError?: () => void }) {
  return <img className="shsn-l" src={url(name, '1x')} srcSet={url(name, '1x') + ' 1x, ' + url(name, '2x') + ' 2x'} alt="" draggable={false} onError={onError} />
}

function Part({ cls, children }: { cls: string; children: ReactNode }) {
  return <div className={'shsn-l shsn-m ' + cls}>{children}</div>
}

const FIGURE_SHARE = 0.55
const RIBBON_GAP = 12

type Span = { left: number; right: number }

function ribbonOf(slot: HTMLElement): HTMLElement | null {
  return slot.closest('.pb')?.querySelector<HTMLElement>('.pb-ribbon') ?? null
}

function textSpan(el: HTMLElement | null): Span | null {
  if (!el || !el.textContent?.trim()) return null
  const range = document.createRange()
  range.selectNodeContents(el)
  const r = range.getBoundingClientRect()
  return r.width > 0 ? { left: r.left - RIBBON_GAP, right: r.right + RIBBON_GAP } : null
}

function freeSpan(slot: Span, text: Span | null): Span {
  if (!text || text.right <= slot.left || text.left >= slot.right || text.right <= text.left) return slot
  const before = { left: slot.left, right: Math.min(slot.right, text.left) }
  const after = { left: Math.max(slot.left, text.right), right: slot.right }
  return after.right - after.left >= before.right - before.left ? after : before
}

function useSlotCenter(box: RefObject<HTMLDivElement | null>, active: boolean): number | null {
  const slots = useSnowSlots()
  const [at, setAt] = useState<number | null>(null)
  useLayoutEffect(() => {
    const screen = box.current?.parentElement
    const slot = screen ? slots.find((el) => screen.contains(el)) : undefined
    if (!active || !screen || !slot) {
      setAt(null)
      return
    }
    const ribbon = ribbonOf(slot)
    const measure = () => {
      const fig = box.current?.querySelector<HTMLElement>('.shsn-fig')
      const need = (fig?.offsetWidth ?? 0) * FIGURE_SHARE
      const r = slot.getBoundingClientRect()
      const free = freeSpan({ left: r.left, right: r.right }, textSpan(ribbon))
      const width = free.right - free.left
      const base = screen.getBoundingClientRect().left + screen.clientLeft
      setAt(width >= need && width > 0 ? Math.round(free.left + width / 2 - base) : null)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(slot)
    watch.observe(screen)
    const retext = new MutationObserver(measure)
    if (ribbon) retext.observe(ribbon, { childList: true, characterData: true, subtree: true })
    return () => {
      watch.disconnect()
      retext.disconnect()
    }
  }, [slots, active])
  return at
}

/** The countdown ticks every second: only the cloud redraws, not the layered figure. */
function Cloud({ end }: { end: number }) {
  const t = useT()
  const left = useCountdown(end, true)
  return (
    <div className="shsn-cloudwrap">
      <div className="shsn-cloud">
        <span>{t('До конца события')}</span>
        <b>{eventLeft(left)}</b>
      </div>
      <i className="shsn-tail" aria-hidden="true" />
    </div>
  )
}

/** Layered figure; its endless transform loops stop while it is scrolled out of sight. */
function Figure({ onBroken }: { onBroken: () => void }) {
  const ref = useOffscreenPause<HTMLDivElement>()
  return (
    <div ref={ref} className="shsn-fig" aria-hidden="true">
      <Layer name="shadow" onError={onBroken} />
      <Part cls="shsn-jump">
        <Part cls="shsn-breath">
          <Part cls="shsn-arm-r">
            <Layer name="arm_r" />
          </Part>
          <Layer name="body" />
          <Part cls="shsn-look">
            <Layer name="head" />
            <Part cls="shsn-eyes">
              <Layer name="eyes" />
            </Part>
            <Part cls="shsn-hat">
              <Layer name="hat" />
              <Part cls="shsn-pomjump">
                <Part cls="shsn-pom">
                  <Layer name="pompom" />
                </Part>
              </Part>
            </Part>
          </Part>
          <Layer name="scarf" />
          <Part cls="shsn-tailjump">
            <Part cls="shsn-tail-l">
              <Layer name="scarf_tail" />
            </Part>
          </Part>
          <Part cls="shsn-shake">
            <Layer name="arm_l" />
            <Layer name="clock" />
            <Part cls="shsn-spin">
              <Part cls="shsn-tick">
                <Layer name="hand" />
              </Part>
            </Part>
          </Part>
        </Part>
      </Part>
    </div>
  )
}

/**
 * Снеговик Millida в шапке магазина (новогодний сезон 01.12–20.01), собранный из слоёв: дышит, смотрит на часы в руке и на зрителя, трясёт часами, иногда машет, раз в 8 секунд подпрыгивает. Только transform, слои совмещены пиксель в пиксель;
 * схема и тайминги — в README снеговика. Рядом облачко «До конца события» с обратным отсчётом.
 * Нет картинок — блока нет, а не пустая рамка.
 */
// Memoized: the shop screen redraws on every service answer, the figure has nothing to redraw.
export const ShopSnowman = memo(function ShopSnowman() {
  const season = useFestive((s) => s.season)
  const status = useDaily((s) => s.status)
  const [broken, setBroken] = useState(false)
  const active = season !== null && !broken
  const sent = status?.season?.endsAt ? Date.parse(status.season.endsAt) : NaN
  const end = Number.isFinite(sent) ? sent : seasonEnd(festiveNow())

  const box = useRef<HTMLDivElement>(null)
  const at = useSlotCenter(box, active)

  if (!active) return null
  const place: CSSProperties = at === null ? { visibility: 'hidden' } : { left: at + 'px', right: 'auto' }
  return (
    <div className="shsn" ref={box} style={place}>
      <Cloud end={end} />
      <Figure onBroken={() => setBroken(true)} />
    </div>
  )
})
