import { useEffect, useMemo, useState } from 'react'
import { t, useT } from '../../i18n'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { openSheet } from './BuySheet'
import { hoverFx } from '../../lib/shopTry'
import { RARITY_NAME_SHORT, RARITY_SHORT, RARITY_TONE, rarityProps } from './rarity'
import { WearBtn } from './WearBtn'
import { Icon } from '../Icon'
import { FxCanvas } from './fx/FxCanvas'
import { equipEffect, loadEffects, sortEffects, withWorn, type EffectCard, type EffectKind, type EffectOrder, type EffectShelf } from './effectsData'
import '../../styles/pixel/effects.css'

const KIND_NAME: Record<EffectKind, () => string> = {
  kill_effect: () => t('Убийство'),
  streak_banner: () => t('Серия'),
  swing_trail: () => t('След меча'),
  aura: () => t('Аура'),
}

/** Окно эффекта: крупная петля на подложке цвета редкости. */
export function EffectStage({ kind, card }: { kind: EffectKind; card: Pick<EffectCard, 'rarity' | 'style'> }) {
  return (
    <div className="fx-stage" {...rarityProps(card.rarity)}>
      <FxCanvas kind={kind} style={card.style} big />
    </div>
  )
}

function EffectNote({ card }: { card: EffectCard }) {
  return (
    <div className="fx-note">
      <span className="fx-rar" {...rarityProps(card.rarity)}>
        {RARITY_NAME_SHORT[card.rarity]}
      </span>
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
export function EffectsSection({ signedIn }: { signedIn: boolean; balance?: number; plusActive?: boolean; onPlus?: () => void; onBalance?: (rubies: number) => void }) {
  const t = useT()
  const [shelves, setShelves] = useState<EffectShelf[]>([])
  const [kind, setKind] = useState<EffectKind | null>(null)
  const [order, setOrder] = useState<EffectOrder>('rare')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    if (!signedIn) return
    let alive = true
    void loadEffects()
      .then((list) => alive && setShelves(list))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [signedIn])
  const shelf = shelves.find((s) => s.kind === kind) ?? shelves[0]
  const items = useMemo(() => (shelf ? sortEffects(shelf.items, order) : []), [shelf, order])
  if (!shelf) return null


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

  // Все эффекты визуалов бесплатны (приказ владельца 18.12.2026): окно только «Применить» или «Снять».
  const open = (card: EffectCard) => {
    const kindNow = shelf.kind
    openSheet({
      name: t(card.name),
      tone: RARITY_TONE[card.rarity],
      art: <EffectStage kind={kindNow} card={card} />,
      note: <EffectNote card={card} />,
      kind: 'effect_owned',
      confirm: card.equipped ? <><Icon id="i-x" />{t('Снять')}</> : t('Надеть'),
      wear: card.equipped ? 'off' : 'on',
      run: async () => {
        await wear(card, !card.equipped)
        return null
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
      <div className="fx-grid" role="list" aria-label={KIND_NAME[shelf.kind]()}>
        {items.map((c) => (
          <div key={c.code} role="listitem" className={'sh-card sv-card fx-card' + (c.equipped ? ' on' : '')} {...rarityProps(c.rarity)} data-kind="effect" data-id={c.code} data-fx-hover onPointerEnter={(e) => e.pointerType === 'mouse' && hoverFx({ kind: shelf.kind, style: c.style })} onPointerLeave={(e) => e.pointerType === 'mouse' && hoverFx(null)}>
            <button className="sv-card-pick fx-pick" aria-label={t(c.name)} disabled={busy === c.code} data-track="shop_fx_pick" onClick={() => open(c)}>
              <FxCanvas kind={shelf.kind} style={c.style} />
              <span className="rar-chip fx-chip" data-rar={c.rarity}>
                {RARITY_SHORT[c.rarity]}
              </span>
            </button>
            <b className="sv-card-name">{t(c.name)}</b>
            <span className="fx-free">{c.equipped ? t('Надето') : t('Куплено')}</span>
            <WearBtn worn={!!c.equipped} className="sv-pbtn" busy={busy === c.code} track="shop_fx_wear" onClick={() => void wear(c, !c.equipped)} />
          </div>
        ))}
      </div>
    </section>
  )
}
