import { ModalX } from '../ModalX'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Ruby } from '../Ruby'
import type { FragmentCard, ItemRef, ShopDay } from '../../lib/rubies'
import { rubyPackPrice, useMoney } from '../../lib/useMoney'
import { track } from '../../lib/telemetry'
import { intlTag, useT } from '../../i18n'
import { AlmostItem, useAlmostDone } from './AlmostDoneSection'
import { PackArt, PctBadge } from './Packs'
import { Timer } from './parts'
import { word } from './rarity'
import {
  leftAfter,
  nextUnaffordable,
  pickOptions,
  recommendPack,
  usePackNeed,
  type PickOption,
  type PackNeed,
} from './packNeed'

const nf = (n: number) => n.toLocaleString(intlTag())

/**
 * Окно выбора пакета при любой нехватке («Пополнить» в «Хочу»,
 * карточка вещи). Рекомендуемый — самый дешёвый, которого хватает на цель,
 * подсвечен и первым; под ним «После покупки останется N» и, если остатка не
 * хватит на следующую вещь, «до „X" не хватит M». Подтверждение покупки — в
 * общем окне покупки (ShopKit).
 */
export function PackPicker({ day, busy, onBuy, fragments, onFinish }: {
  day: ShopDay
  busy: string
  onBuy: (option: PickOption, need: PackNeed, recommended: boolean) => void
  /** Начатые вещи: те, что можно собрать прямо сейчас на имеющиеся рубины, стоят рядом с пакетами. */
  fragments?: FragmentCard[]
  onFinish: (f: { item: ItemRef; topUp: number; have: number; need: number }) => void
}) {
  const t = useT()
  useMoney()
  const need = usePackNeed((s) => s.need)
  const close = usePackNeed((s) => s.close)
  const almost = useAlmostDone(need ? fragments : undefined)

  useEffect(() => {
    if (need) track('pack_picker_open', { from: need.from, target: need.target })
  }, [need])

  useEffect(() => {
    if (!need) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [need, close])

  if (!need) return null
  const held = day.balance
  const options = pickOptions(day)
  const rec = recommendPack(options, held, need.target)
  const rest = options.filter((o) => o.code !== rec?.code).sort((a, b) => a.kopecks - b.kopecks)
  const ordered = rec ? [rec, ...rest] : rest
  const title = need.title ?? (need.item ? t('на «{name}»', { name: need.item.card.item.name }) : t('до цели'))

  const ready = almost.flatMap((x) => (x.way.kind === 'buy' && x.way.price <= held ? [{ x, price: x.way.price }] : [])).slice(0, 2)

  const pick = (o: PickOption) => {
    onBuy(o, need, o.code === rec?.code)
    close()
  }

  return createPortal(
    <div className="modal-bg open vis pp-bg" onClick={close}>
      <div className="modal pp" role="dialog" aria-label={t('Выбор пакета')} onClick={(e) => e.stopPropagation()}>
        <ModalX onClick={close} />
        <div className="pp-head">
          <b className="pp-title">{t('Сколько рубинов взять')}</b>
          <span className="pp-sub">
            {t('Нужно')} <Ruby size={15} /> <b>{nf(need.target)}</b> {title}
          </span>
        </div>
        <div className="pp-list">
          {ordered.map((o) => {
            const isRec = o.code === rec?.code
            const left = leftAfter(held, o, need.target)
            const next = isRec && left >= 0 ? nextUnaffordable(day, left, need.item?.card.item.code) : null
            return (
              <button
                key={o.code}
                className={'pp-opt' + (isRec ? ' is-rec' : '')}
                disabled={busy === o.code}
                data-track={isRec ? 'pack_pick_rec' : 'pack_pick_alt'}
                data-kind="ruby_pack"
                data-id={o.code}
                onClick={() => pick(o)}
              >
                {isRec ? <span className="pp-rec-tag">{t('Советуем')}</span> : null}
                <span className="pp-opt-art">
                  <PackArt src={o.art} />
                  <PctBadge pct={o.badgePct ?? 0} />
                </span>
                <span className="pp-opt-mid">
                  <b className="pp-opt-n">
                    <Ruby size={18} />
                    {nf(o.rubies)}
                  </b>
                  {o.endsAt ? <Timer to={o.endsAt} /> : null}
                  {isRec ? (
                    <small className="pp-left">
                      {left >= 0 ? t('После покупки останется {n}', { n: nf(left) }) : t('Ещё не хватит {n} {word}', { n: nf(-left), word: word(-left) })}
                    </small>
                  ) : null}
                  {next ? <small className="pp-next">{t('до «{name}» не хватит {n}', { name: next.name, n: nf(next.price - left) })}</small> : null}
                </span>
                <span className="pp-opt-price">{rubyPackPrice(o.code, o.kopecks)}</span>
              </button>
            )
          })}
        </div>
        {ready.length ? (
          <div className="pp-almost">
            <b className="pp-almost-t">{t('Почти собрано')}</b>
            <div className="al-list one" role="list">
              {ready.map(({ x, price }) => (
                <AlmostItem key={x.card.item.code} x={x} busy={busy === x.card.item.code}
                  onBuy={() => {
                    close()
                    onFinish({ item: x.card.item, topUp: price, have: x.card.have, need: x.card.need })
                  }} />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
