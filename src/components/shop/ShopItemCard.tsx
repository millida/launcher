import type { CSSProperties, ReactNode, Ref } from 'react'
import '../../styles/pixel/shop-card.css'
import type { ItemRef, Rarity } from '../../lib/rubies'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { useT } from '../../i18n'
import { twoLineWidth } from '../../lib/twoLines'
import { playUiSound, tapSound } from '../../lib/uiSound'
import { ItemCardArt } from './ItemCardArt'
import { RarityPlate } from './rarityUi'

/** Цена кнопкой внизу карточки: той же высоты и на том же месте, что «Надеть» у своей вещи. */
export function CardBtn({ children, track, id, disabled, onClick }: { children: ReactNode; track: string; id?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn sm secondary sic-buy" disabled={disabled} data-track={track} data-id={id}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}>
      {children}
    </button>
  )
}

/**
 * Одна карточка вещи на все сетки (владелец 18.12.2026): картинка, название по центру, маленькая плашка редкости
 * (как плашка рубинов), цена кнопкой. Приглушённый плоский тон, кромка цвета редкости (.mk-px-ring). Отступы одни на
 * все карточки (shop-card.css, .sic-v): высота не зависит от того, в одну строку имя или в две, — лишнее берёт картинка.
 * compact — для мелких клеток (веер ящика, лента, пропуск): без названия и цены, только вещь и полоса редкости.
 */

export interface ShopItemCardProps {
  item?: ItemRef
  /** Вместо картинки вещи (эффекты, значки). */
  art?: ReactNode
  name: string
  rarity: Rarity
  /** Плашка цены: содержимое (рубины и число, «Твоё»). */
  price?: ReactNode
  /** Шанс выпадения из ящиков, %: показывается в подсказке редкости. */
  chance?: number
  /** Кнопка внизу: цена (CardBtn), «Надеть», «Снять». Строка `price` тогда не рисуется, если карточка стоит, а не лежит. */
  act?: ReactNode
  /** Что сделает нажатие на карточку («Примерить», «Открыть»): плашка поверх картинки под мышью. */
  hint?: string
  /** Карточка лёжа («Почти собрано»): своя сетка, общие отступы не действуют. */
  row?: boolean
  selected?: boolean
  /** Надето сейчас: рамка зелёная, у выбранной — белая. */
  worn?: boolean
  /** Бейджи поверх карточки (Надето, Твоё). */
  extra?: ReactNode
  /** Без кнопки: карточка только показывает вещь. */
  static?: boolean
  /** Мелкая клетка: без названия и цены. */
  compact?: boolean
  /** Без плашки редкости: товар не вещь (пакет рубинов). Цвет подложки — по `rarity`. */
  noRarity?: boolean
  pressed?: boolean
  index?: number
  className?: string
  dataId?: string
  kind?: string
  btnRef?: Ref<HTMLButtonElement>
  onPick?: () => void
  onEnter?: (pointerType: string) => void
  onLeave?: (pointerType: string) => void
  extraProps?: Record<string, unknown>
}

/** Мышь сама пришла на карточку, а не карточка подъехала под неё при прокрутке: тогда тик не нужен. */
let last = { x: -1, y: -1 }
function moved(e: { clientX: number; clientY: number }) {
  const same = e.clientX === last.x && e.clientY === last.y
  last = { x: e.clientX, y: e.clientY }
  return !same
}

export function ShopItemCard(p: ShopItemCardProps) {
  const t = useT()
  const step = RARITY_PALETTE[p.rarity] ?? RARITY_PALETTE.COMMON
  const style = { ['--sic-tone' as string]: step.tone, ['--sic-solid' as string]: step.solid, ['--sic-ink' as string]: step.ink, ['--i' as string]: p.index ?? 0 } as CSSProperties
  const tall = !p.compact && !p.row
  const long = tall ? twoLineWidth(p.name) : 0
  const price = p.price != null && !p.compact && !(tall && p.act)
  const inner = (
    <>
      <span className="sic-art">
        {p.art ?? (p.item ? <ItemCardArt item={p.item} /> : null)}
        {p.hint && !p.static ? <span className="btn sm primary wear-on sic-try" aria-hidden="true">{p.hint}</span> : null}
      </span>
      {p.compact ? null : <span className="sic-name" style={long ? ({ ['--sic-n' as string]: long } as CSSProperties) : undefined}>{p.name}</span>}
      {p.noRarity ? null : (
        <span className="sic-rar" title={p.compact ? step.hint() : undefined}>
          <RarityPlate rarity={p.rarity} small />
        </span>
      )}
      {p.compact || p.noRarity ? null : (
        <span className="sic-tip" role="tooltip">
          {step.hint()}
          {p.chance != null ? <b>{t('Из ящиков: {n}%', { n: p.chance })}</b> : null}
        </span>
      )}
      {price ? <span className="sic-price">{p.price}</span> : null}
    </>
  )
  return (
    <div role={p.compact ? undefined : 'listitem'} className={'sic' + (p.compact ? ' sic-compact' : '') + (tall ? ' sic-v' + (p.act ? ' has-act' : price ? ' has-price' : '') + (p.noRarity ? ' no-rar' : '') + (p.static ? '' : ' is-press') : '') + (p.selected ? ' on' : '') + (p.worn ? ' worn' : '') + (p.className ? ' ' + p.className : '')} data-rar={p.rarity} data-kind={p.kind} data-id={p.dataId} style={style} {...p.extraProps}
      onPointerEnter={p.onEnter && ((e) => { if (e.pointerType === 'mouse' && moved(e)) playUiSound('focus'); p.onEnter?.(e.pointerType) })}
      onPointerLeave={p.onLeave && ((e) => p.onLeave?.(e.pointerType))}>
      {p.static ? (
        <div className="sic-pick">{inner}</div>
      ) : (
        <button
          ref={p.btnRef}
          className="sic-pick"
          aria-pressed={p.pressed}
          aria-label={p.name}
          data-nosound
          onClick={() => {
            tapSound('select')
            p.onPick?.()
          }}
        >
          {inner}
        </button>
      )}
      {p.act ? <div className="sic-act">{p.act}</div> : null}
      {p.extra}
      <span className="mk-px-ring sic-ring" aria-hidden="true" />
    </div>
  )
}
