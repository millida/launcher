import { useVariantPreview } from '../../lib/variantArt'
import { artFit } from '../../lib/artFit'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { CurrencyIcon } from '../CurrencyIcon'
import { cosmeticSlotIcon } from '../../lib/cosmeticSlots'
import type { ItemRef } from '../../lib/rubies'
import { RARITY_SOLID, RARITY_TONE } from './rarity'
import { intlTag, t } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'
import { onRenderGate, renderLive } from '../../lib/renderGate'
import { saleNow } from '../../lib/shopSale'
import '../../styles/pixel/countdown.css'

/**
 * Осколок — вторая валюта. Рисунок, а не значок: как рубин, это предмет,
 * который игрок копит. Кристалл из ромбов, без сглаживания контура.
 *
 * Тёмная ступенчатая обводка в одну клетку (правка владельца 23.09.2026:
 * «у осколка нет тени — сливается с зелёным»): тот же силуэт, сдвинутый на
 * клетку в четыре стороны, под кристаллом, плюс жёсткая тень на клетку ниже.
 * Читается на зелёном, фиолетовом и тёмном фоне одинаково.
 */
export function Shard({ size = 18 }: { size?: number }) {
  return <CurrencyIcon art="shard" size={size} className="sh-shard" />
}

/** «до 24 сентября» по Москве: смена дня магазина — 00:00 МСК. */
export function untilLabel(iso: string): string {
  return t('до {date}', { date: new Date(iso).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }) })
}

/** Сколько целых часов осталось (минимум 1): для спокойной строки «через 3 ч». */
export function hoursLeft(iso: string): number {
  return Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 3_600_000))
}

/* ── Таймеры ───────────────────────────────────────────────────────────────
 * Правка владельца 23.09.2026: «нет таймеров — надо таймеры». Модель экономики
 * запрещала отсчёт как давление; здесь отсчёт спокойный: серый, без секунд и
 * без красного, обновляется раз в 20 секунд. Одни часы на весь экран. */

const listeners = new Set<(now: number) => void>()
let tick: (() => void) | null = null
function subscribeNow(fn: (now: number) => void) {
  listeners.add(fn)
  if (!tick) tick = liveInterval(() => listeners.forEach((l) => l(Date.now())), 20_000)
  return () => {
    listeners.delete(fn)
    if (!listeners.size) {
      tick?.()
      tick = null
    }
  }
}

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => subscribeNow(setNow), [])
  return now
}

/** «2д 14ч», «5ч 12м», «12 мин», «меньше минуты». */
export function leftLabel(ms: number): string {
  if (ms <= 60_000) return t('меньше минуты')
  const min = Math.floor(ms / 60_000)
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return t('{d}д {h}ч', { d, h })
  if (h > 0) return t('{h}ч {m}м', { h, m: String(m).padStart(2, '0') })
  return t('{m} мин', { m })
}

/**
 * Живой отсчёт до `to` по часам службы. Строкой — «15д 8ч»; `tiles` — плитками с секундами, каждая меняется ровно на своей
 * секунде. Дошёл до нуля — один раз зовёт `onEnd` (обновить витрину).
 */
export function Countdown({ to, onEnd, tiles }: { to: string; onEnd?: () => void; tiles?: boolean }) {
  useNow()
  const left = new Date(to).getTime() - saleNow()
  const fired = useRef(false)
  const [, wake] = useState(0)
  // Общие часы тикают раз в 20 с — к нулю будим точно в срок, а плитки ещё и на каждой секунде.
  useEffect(() => {
    let id = 0
    const arm = () => {
      window.clearTimeout(id)
      const ms = new Date(to).getTime() - saleNow()
      if (ms > 0 && renderLive()) id = window.setTimeout(step, tiles ? (ms % 1000 || 1000) + 4 : Math.min(ms + 4, 2_147_000_000))
    }
    const step = () => {
      wake((n) => n + 1)
      arm()
    }
    arm()
    const off = onRenderGate(step)
    return () => {
      window.clearTimeout(id)
      off()
    }
  }, [to, tiles])
  useEffect(() => {
    if (left <= 0 && !fired.current) {
      fired.current = true
      onEnd?.()
    }
  }, [left <= 0])
  useEffect(() => {
    fired.current = false
  }, [to])
  if (!tiles) return <>{leftLabel(Math.max(0, left))}</>
  const s = Math.ceil(Math.max(0, left) / 1000)
  const cells: [number, string][] = [[Math.floor(s / 86_400), t('дни')], [Math.floor(s / 3600) % 24, t('часы')], [Math.floor(s / 60) % 60, t('минуты')], [s % 60, t('секунды')]]
  return (
    <span className="ctd" role="timer">
      {cells.map(([n, word]) => (
        <span key={word}>
          <b>{String(n).padStart(2, '0')}</b>
          <small>{word}</small>
          <span className="mk-px-ring" aria-hidden="true" />
        </span>
      ))}
    </span>
  )
}

/** Плашка-таймер: часы, подпись, время. Спокойная, без красного. */
export function Timer({ to, label, big, onEnd }: { to: string; label?: string; big?: boolean; onEnd?: () => void }) {
  return (
    <span className={'sh-tag sh-timer' + (big ? ' big' : '')}>
      <Icon id="i-clock" />
      {label ? <span>{label}</span> : null}
      <b>
        <Countdown to={to} onEnd={onEnd} />
      </b>
    </span>
  )
}

/** Ступеней в анимации скидки: цена «щёлкает» вниз, как счётчик в игре. */
const DROP_STEPS = 6
const DROP_MS = 90

/**
 * Скидка — ступенями (рецепт «сока», docs/DESIGN-JUICE.md): сначала видна
 * полная цена, её перечёркивает линия, и число щёлкает вниз до цены со
 * скидкой за 6 шагов. Один раз при появлении; reduced-motion — сразу итог.
 */
function useStepDown(from: number, to: number): number {
  const [shown, setShown] = useState(from > to ? from : to)
  useEffect(() => {
    if (!(from > to) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setShown(to)
    let k = 0
    setShown(from)
    const id = window.setInterval(() => {
      k++
      setShown(k >= DROP_STEPS ? to : Math.round((from - ((from - to) * k) / DROP_STEPS) / 10) * 10)
      if (k >= DROP_STEPS) window.clearInterval(id)
    }, DROP_MS)
    return () => window.clearInterval(id)
  }, [from, to])
  return shown
}

/** Цена в рубинах; при скидке старая зачёркнута рядом, новая «щёлкает» вниз. */
export function Price({ price, base, big, shards }: { price: number; base?: number; big?: boolean; /** Цена в осколках. */ shards?: boolean }) {
  const off = !!base && base > price
  const shown = useStepDown(off ? base! : price, price)
  return (
    <span className={'sh-pr' + (big ? ' big' : '') + (off ? ' is-off' : '')}>
      {shards ? <Shard size={big ? 20 : 15} /> : <Ruby size={big ? 20 : 15} />}
      <b>{shown.toLocaleString(intlTag())}</b>
      {off ? <s>{base!.toLocaleString(intlTag())}</s> : null}
    </span>
  )
}

/** Превью вещи на подложке цвета редкости. */
export function ItemArt({ item, size = 'md', fit }: { item: ItemRef; size?: 'sm' | 'md' | 'lg'; fit?: boolean }) {
  // У части вещей превью на CDN ещё нет (замер 23.09.2026: плащ из линии часов
  // отдал 404) — вместо битой картинки значок слота.
  const [broken, setBroken] = useState(false)
  const [zoom, setZoom] = useState('')
  // Мерцание редкости: у эпических и легендарных в превью вспыхивают
  // пиксели-искры (steps, без свечения) — видно издалека, что вещь особая.
  const rare = item.rarity === 'EPIC' || item.rarity === 'LEGENDARY' || item.rarity === 'MYTHIC'
  // Вещь-расцветка (v3.1): превью перекрашено в свою расцветку.
  const src = useVariantPreview(item.preview, item.tintFrom, item.tintFrom ? item.color : null)
  return (
    <span className={'sh-art ' + size} style={toneStyle(item)}>
      {rare ? (
        <>
          <i className="sh-tw t1" aria-hidden="true" />
          <i className="sh-tw t2" aria-hidden="true" />
          <i className="sh-tw t3" aria-hidden="true" />
        </>
      ) : null}
      {item.preview && !src && !broken ? null : src && !broken ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          crossOrigin={fit ? 'anonymous' : undefined}
          style={zoom ? { transform: zoom } : undefined}
          onLoad={fit ? (e) => setZoom(artFit(e.currentTarget)) : undefined}
          onError={() => setBroken(true)}
        />
      ) : (
        <Icon id={cosmeticSlotIcon(item.slot)} />
      )}
    </span>
  )
}

/** Цвет редкости для карточки: --sh-tone читает магазин, --rar — слой эффекта (rarity.css). */
export const toneStyle = (item: ItemRef): CSSProperties => ({
  ['--sh-solid' as string]: RARITY_SOLID[item.rarity],
  ['--sh-tone' as string]: RARITY_TONE[item.rarity],
  ['--rar' as string]: RARITY_TONE[item.rarity],
})

/**
 * Шапка блока: заголовок, справа — строка-факт или действие. Без значка:
 * значки у заголовков владелец убрал 23.09.2026 («Ночной рынок, витрина —
 * иконки вообще нельзя»).
 */
export function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="sh-head">
      <h2>{title}</h2>
      {children}
    </div>
  )
}

/* ── Ровная сетка магазина ─────────────────────────────────────────────────
 * Правка владельца 23.09.2026: «витрина дня в две строки — некрасиво; все
 * карточки одного размера, 4 или 8 в ряд». Сетка одна на весь магазин:
 * 8 колонок, у́же — 4, совсем узко — 2 (container query в shop.css). Каждая
 * карточка — ровно одна клетка одной высоты. Чтобы ряд не рвался, у блока
 * есть «ведущая» плитка (заголовок, таймер, цена, кнопка), которая занимает
 * ровно столько клеток, сколько не хватает до полного ряда. */

const spanFor = (n: number, cols: number) => (n % cols === 0 ? cols : cols - (n % cols))
/** Ширина ведущей плитки при 8, 4 и 2 колонках для блока из `n` карточек. */
export const leadSpans = (n: number): CSSProperties => ({
  ['--l8' as string]: spanFor(n, 8),
  ['--l4' as string]: spanFor(n, 4),
  ['--l2' as string]: spanFor(n, 2),
})

/** Классы ширины ведущей плитки: `l4-1` — при 4 колонках она в одну клетку (тогда раскладка столбиком). */
export const leadCls = (n: number): string => 'l8-' + spanFor(n, 8) + ' l4-' + spanFor(n, 4) + ' l2-' + spanFor(n, 2)

/* ── Сетка секции (правка владельца 24.09.2026) ────────────────────────────
 * «Баннер на полстроки, потом целая строчка — не очень». Теперь у секции
 * шапка-строка (заголовок + таймер/баланс справа), под ней — ровная сетка
 * одинаковых карточек без ведущей плитки. Колонок столько, чтобы ряды были
 * полными: 12 вещей — 6 в ряд, 5 пакетов — 5, 4 вещи набора — 4. У́же —
 * 4 и 2 колонки (container query в shop.css). */

/** Лучшее число колонок от 4 до 8: меньше всего пустых клеток, при равенстве — шире. */
export function bestCols(n: number, max = 8, min = 4): number {
  if (n <= min) return Math.max(1, n)
  if (n <= max) return n
  let best = max
  let waste = Infinity
  for (let c = max; c >= min; c--) {
    const w = Math.ceil(n / c) * c - n
    if (w < waste) {
      waste = w
      best = c
    }
  }
  return best
}

/** Колонки сетки секции из `n` одинаковых карточек при широком, среднем и узком окне. */
export const gridCols = (n: number): CSSProperties => ({
  ['--c8' as string]: bestCols(n),
  ['--c4' as string]: n <= 5 ? Math.max(1, n) : bestCols(n, 4, 3),
  ['--c2' as string]: Math.min(2, Math.max(1, n)),
})

/** Хвост ряда без ведущей плитки: пустые клетки занимает таймер обновления. */
export function RowFill({ n, children }: { n: number; children: ReactNode }) {
  const f = (cols: number) => (cols - (n % cols)) % cols
  return (
    <div
      className={'sh-card sh-fill f8-' + f(8) + ' f4-' + f(4) + ' f2-' + f(2)}
      style={{ ['--f8' as string]: f(8) || 1, ['--f4' as string]: f(4) || 1, ['--f2' as string]: f(2) || 1 }}
    >
      {children}
    </div>
  )
}
