import { useEffect, useState } from 'react'
import { Ruby } from '../Ruby'
import { intlTag, t, useT } from '../../i18n'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { BuyLabel, openSheet } from './BuySheet'
import { openPackNeed } from './packNeed'
import { RARITY_NAME_SHORT } from './rarity'
import { EffectArt } from './EffectArt'
import { buyEffect, equipEffect, loadEffects, withBought, withWorn, type EffectCard, type EffectKind, type EffectShelf } from './effectsData'
import '../../styles/pixel/effects.css'

const KIND_NAME: Record<EffectKind, () => string> = {
  kill_effect: () => t('Убийство'),
  streak_banner: () => t('Серия'),
  swing_trail: () => t('След меча'),
  aura: () => t('Аура'),
}

const tone = (c: EffectCard) => ({ ['--rar' as string]: `var(--m-rarity-${c.rarity.toLowerCase()})` })

/**
 * Раздел «Эффекты»: убийство, баннер серии, след меча, аура. Карточка — петля
 * эффекта и цена; нажатие открывает окно покупки, где эффект идёт целиком
 * (примерка). Купленный надевается одной кнопкой, снимается ею же: тогда мод
 * берёт вид из своих настроек. Виды убийства и ауры входят в PLUS: у подписчика они и так есть, остальным продаются штучно.
 */
export function EffectsSection({ balance, signedIn, onBalance }: { balance: number; signedIn: boolean; onBalance: (rubies: number) => void }) {
  const t = useT()
  const [shelves, setShelves] = useState<EffectShelf[]>([])
  const [kind, setKind] = useState<EffectKind | null>(null)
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
  if (!shelves.length) return null
  const shelf = shelves.find((s) => s.kind === kind) ?? shelves[0]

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
    if (card.owned) return void wear(card, !card.equipped)
    if (card.price > balance) {
      openPackNeed({ target: card.price, from: 'effect', title: card.name })
      return
    }
    openSheet({
      kind: 'effect',
      name: card.name,
      art: (
        <div className="fx-stage">
          <EffectArt kind={shelf.kind} style={card.style} rarity={card.rarity} play />
        </div>
      ),
      confirm: <BuyLabel price={card.price} />,
      run: async () => {
        try {
          const res = await buyEffect(card.code, card.price)
          onBalance(res.balance)
          setShelves((list) => withBought(list, card.code, false))
          return { onWear: () => void wear(card, true) }
        } catch (e) {
          showToast(apiErrorText(e, t('Не получилось, попробуй ещё раз')), 'error')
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
      <div className="fx-tabs" role="tablist">
        {shelves.map((s) => (
          <button key={s.kind} role="tab" aria-selected={s.kind === shelf.kind} className={'sv-chip' + (s.kind === shelf.kind ? ' on' : '')} data-track={'shop_fx_' + s.kind} onClick={() => setKind(s.kind)}>
            {KIND_NAME[s.kind]()}
          </button>
        ))}
      </div>
      <div className="sv-rail-wrap">
        <div className="sv-rail" role="list" aria-label={KIND_NAME[shelf.kind]()}>
          {shelf.items.map((c) => (
            <div key={c.code} role="listitem" className="sh-card sv-card td-card fx-card" style={tone(c)} data-kind="effect" data-id={c.code} data-rar={c.rarity}>
              <button className="sv-card-pick" aria-label={c.name} disabled={busy === c.code} data-track="shop_fx_pick" onClick={() => open(c)}>
                <EffectArt kind={shelf.kind} style={c.style} rarity={c.rarity} />
                <span className="sv-corner">{RARITY_NAME_SHORT[c.rarity]}</span>
                {c.plus && !c.owned ? <span className="fx-plus">{t('В PLUS')}</span> : null}
              </button>
              <b className="sv-card-name">{c.name}</b>
              {c.owned ? (
                <button className={'btn md sv-pbtn ' + (c.equipped ? 'primary' : 'secondary')} disabled={busy === c.code} data-track="shop_fx_wear" onClick={() => void wear(c, !c.equipped)}>
                  {c.equipped ? t('Снять') : t('Надеть')}
                </button>
              ) : (
                <button className={'btn md sv-pbtn ' + (c.price > balance ? 'secondary' : 'primary')} disabled={busy === c.code} data-track="shop_fx_buy" onClick={() => open(c)}>
                  <Ruby size={16} />
                  {c.price.toLocaleString(intlTag())}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
