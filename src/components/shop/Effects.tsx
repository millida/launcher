import { useEffect, useMemo, useState } from 'react'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { intlTag, t, useT } from '../../i18n'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { BuyLabel, openSheet } from './BuySheet'
import { openPackNeed } from './packNeed'
import { RARITY_NAME_SHORT, RARITY_SHORT, RARITY_TONE, rarityProps } from './rarity'
import { FxCanvas } from './fx/FxCanvas'
import { OffBadge } from './SetsV2'
import { movedItemPrice } from '../../lib/rubies'
import { useShopSale } from '../../state/shopSale'
import { buyEffect, equipEffect, loadEffects, sortEffects, withBought, withWorn, type EffectCard, type EffectKind, type EffectOrder, type EffectShelf } from './effectsData'
import '../../styles/pixel/effects.css'

const KIND_NAME: Record<EffectKind, () => string> = {
  kill_effect: () => t('Убийство'),
  streak_banner: () => t('Серия'),
  swing_trail: () => t('След меча'),
  aura: () => t('Аура'),
}

/** Строка над сеткой — только у типов, которые входят в PLUS (служба: EFFECT_IN_PLUS). */
const PLUS_LINE: Partial<Record<EffectKind, () => string>> = {
  kill_effect: () => t('Все эффекты убийства — бесплатно с PLUS'),
  aura: () => t('Все ауры — бесплатно с PLUS'),
}

/** Окно эффекта: крупная петля на подложке цвета редкости. */
function EffectStage({ kind, card }: { kind: EffectKind; card: EffectCard }) {
  return (
    <div className="fx-stage" {...rarityProps(card.rarity)}>
      <FxCanvas kind={kind} style={card.style} big />
    </div>
  )
}

function EffectNote({ card }: { card: EffectCard }) {
  const t = useT()
  return (
    <div className="fx-note">
      <span className="fx-rar" {...rarityProps(card.rarity)}>
        {RARITY_NAME_SHORT[card.rarity]}
      </span>
      {card.plus ? (
        <span className="fx-note-plus">
          <PxIcon name="crown" size={18} />
          {t('Входит в PLUS')}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Раздел «Эффекты»: убийство, баннер серии, след меча, аура. Карточка — живая петля
 * эффекта (fx/), редкость, цена; сначала редкие. Нажатие — окно эффекта: крупная
 * петля, редкость, цена, «Купить» или «Надеть». Виды убийства и ауры входят в PLUS —
 * одна строка над сеткой и корона на карточке. Бесплатного декабря у эффектов нет:
 * акция открывает визуалы мода, а эффекты — косметика (мод: cosmetic = true).
 */
export function EffectsSection({
  balance,
  signedIn,
  plusActive = false,
  onPlus,
  onBalance,
}: {
  balance: number
  signedIn: boolean
  plusActive?: boolean
  onPlus?: () => void
  onBalance: (rubies: number) => void
}) {
  const t = useT()
  const [shelves, setShelves] = useState<EffectShelf[]>([])
  const [kind, setKind] = useState<EffectKind | null>(null)
  const [order, setOrder] = useState<EffectOrder>('rare')
  const [busy, setBusy] = useState('')
  const sale = useShopSale()
  /** Цена эффекта сменилась при открытом магазине: полки перечитываются. */
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    if (!signedIn) return
    let alive = true
    void loadEffects()
      .then((list) => alive && setShelves(list))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [signedIn, sale, moved])
  const shelf = shelves.find((s) => s.kind === kind) ?? shelves[0]
  const items = useMemo(() => (shelf ? sortEffects(shelf.items, order) : []), [shelf, order])
  if (!shelf) return null

  const subscribed = plusActive || shelf.items.some((i) => i.viaPlus)
  const plusLine = shelf.items.some((i) => i.plus) ? PLUS_LINE[shelf.kind] : undefined

  const wear = async (card: EffectCard, on: boolean) => {
    setBusy(card.code)
    try {
      await equipEffect(shelf.kind, on ? card.code : null)
      setShelves((list) => withWorn(list, shelf.kind, on ? card.code : null))
    } catch (e) {
      showToast(apiErrorText(e, t('Не получилось, попробуй ещё раз')), 'error')
    } finally {
      setBusy('')
    }
  }

  const open = (card: EffectCard) => {
    const kindNow = shelf.kind
    const base = { name: t(card.name), tone: RARITY_TONE[card.rarity], art: <><EffectStage kind={kindNow} card={card} />{card.cut && !card.owned ? <span className="sv-corner"><OffBadge pct={card.cut.pct} /></span> : null}</>, note: <EffectNote card={card} /> }
    if (card.owned)
      return openSheet({
        ...base,
        kind: 'effect_owned',
        confirm: card.equipped ? t('Снять') : t('Надеть'),
        run: async () => {
          await wear(card, !card.equipped)
          return null
        },
      })
    openSheet({
      ...base,
      kind: 'effect',
      confirm: <BuyLabel price={card.price} was={card.cut?.was} />,
      run: async () => {
        if (card.price > balance) {
          openPackNeed({ target: card.price, from: 'effect', title: t(card.name) })
          return null
        }
        try {
          const res = await buyEffect(card.code, card.price)
          onBalance(res.balance)
          setShelves((list) => withBought(list, card.code, false))
          return { onWear: () => void wear(card, true) }
        } catch (e) {
          showToast(apiErrorText(e, t('Не получилось, попробуй ещё раз')), 'error')
          if (movedItemPrice(e)) setMoved((n) => n + 1)
          throw e
        }
      },
    })
  }

  return (
    <section id="shop-effects" className="sv-sec" data-section="effects">
      <div className="sh-head">
        <h2>{t('Эффекты')}</h2>
      </div>
      <div className="fx-bar">
        <div className="fx-tabs" role="tablist">
          {shelves.map((s) => (
            <button key={s.kind} role="tab" aria-selected={s.kind === shelf.kind} className={'sv-chip' + (s.kind === shelf.kind ? ' on' : '')} data-track={'shop_fx_' + s.kind} onClick={() => setKind(s.kind)}>
              {KIND_NAME[s.kind]()}
            </button>
          ))}
        </div>
        <div className="segs fx-sort" role="radiogroup" aria-label={t('Порядок')}>
          {(['rare', 'cheap'] as const).map((o) => (
            <button key={o} role="radio" aria-checked={order === o} className={'seg' + (order === o ? ' on' : '')} data-track={'shop_fx_sort_' + o} onClick={() => setOrder(o)}>
              {o === 'rare' ? t('Редкие') : t('Дешёвые')}
            </button>
          ))}
        </div>
      </div>
      {plusLine ? (
        <div className="fx-plusline">
          <PxIcon name="crown" size={18} />
          <span>{subscribed ? t('Все они уже твои с PLUS') : plusLine()}</span>
          {!subscribed && onPlus ? (
            <button className="btn sm secondary" data-track="shop_fx_plus" onClick={onPlus}>
              PLUS
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="fx-grid" role="list" aria-label={KIND_NAME[shelf.kind]()}>
        {items.map((c) => (
          <div key={c.code} role="listitem" className={'sh-card sv-card fx-card' + (c.equipped ? ' on' : '')} {...rarityProps(c.rarity)} data-kind="effect" data-id={c.code} data-fx-hover>
            <button className="sv-card-pick fx-pick" aria-label={t(c.name)} disabled={busy === c.code} data-track="shop_fx_pick" onClick={() => open(c)}>
              <FxCanvas kind={shelf.kind} style={c.style} />
              {c.cut && !c.owned ? <span className="sv-corner"><OffBadge pct={c.cut.pct} /></span> : null}
              <span className="rar-chip fx-chip" data-rar={c.rarity}>
                {RARITY_SHORT[c.rarity]}
              </span>
              {c.plus ? (
                <span className="fx-crown" aria-label={t('Входит в PLUS')}>
                  <PxIcon name="crown" size={18} />
                </span>
              ) : null}
            </button>
            <b className="sv-card-name">{t(c.name)}</b>
            {c.owned ? (
              <button className={'btn md sv-pbtn ' + (c.equipped ? 'primary' : 'secondary')} disabled={busy === c.code} data-track="shop_fx_wear" onClick={() => void wear(c, !c.equipped)}>
                {c.equipped ? t('Снять') : t('Надеть')}
              </button>
            ) : (
              <button className={'btn md sv-pbtn ' + (c.price > balance ? 'secondary' : 'primary')} disabled={busy === c.code} data-track="shop_fx_buy" onClick={() => open(c)}>
                <Ruby size={16} />
                {c.price.toLocaleString(intlTag())}
                {c.cut ? <s className="sv-was">{c.cut.was.toLocaleString(intlTag())}</s> : null}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
