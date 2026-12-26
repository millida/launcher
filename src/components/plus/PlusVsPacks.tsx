import type { ReactNode } from 'react'
import { Ruby } from '../Ruby'
import { MillidaLogo } from '../MillidaLogo'
import { Shard } from '../shop/parts'
import { ChestArt } from '../daily/ChestArt'
import { useOfferTotals } from '../daily/passTotals'
import { chestCount } from '../daily/plusPass'
import { tierPct, type Rules, type ShopPack } from '../../lib/rubies'
import { oncePrice, plusCheaper, useMoney } from '../../lib/useMoney'
import { timesCheaper, usualKopecks } from '../../lib/plusWorth'
import { usePlusOffer } from '../../lib/plusOffer'
import { PlusPrice } from './PlusPrice'
import { formatNumber, useT } from '../../i18n'
import { plural } from '../../lib/format'
import type { Tier } from './PlusV4'
import '../../styles/pixel/plus-vs-packs.css'

function Get({ art, n, name }: { art: ReactNode; n: string; name: string }) {
  return (
    <li>
      <span aria-hidden="true">{art}</span>
      <b>{n}</b>
      <small>{name}</small>
    </li>
  )
}

/**
 * «Рубины»: те же рубины разово и с PLUS рядом (владелец 24.12.2026). Рубины в подписке стоят столько же, выгода — в том,
 * что идёт сверху, и в оплате за год; все числа — из живых цен и сезона службы.
 */
export function PlusVsPacks({ rules, packs, onBuy }: { rules?: Rules | null; packs: readonly ShopPack[]; onBuy: (tier: Tier) => void }) {
  const t = useT()
  useMoney()
  const plus = useOfferTotals(rules?.season)?.plus
  const { month, year } = usePlusOffer('PLUS')
  const once = plus ? oncePrice(plus.rubies, packs) : null
  if (!plus || !month || !once || !plus.rubies) return null
  const chests = chestCount(plus)
  const chest = plus.chests.LEGEND ? 'LEGEND' : plus.chests.EPIC ? 'EPIC' : plus.chests.RARE ? 'RARE' : 'COMMON'
  const rubies = formatNumber(plus.rubies)
  // Сравнение с той ценой, что стоит рядом: месяц при оплате за год, а без года — обычный месяц.
  const cheaper = year ? timesCheaper(usualKopecks(plus.rubies, packs), year.deal.perMonth) : plusCheaper(plus.rubies, packs)
  return (
    <div className="pvp" data-kind="plus_vs_packs">
      <div className="pvp-once">
        <small>{t('Разово')}</small>
        <span className="pvp-n"><Ruby size={30} /><b>{rubies}</b></span>
        <i>{once}</i>
      </div>
      <span className="pvp-go" aria-hidden="true"><svg viewBox="0 0 24 24" width={26} height={26} fill="currentColor"><path d="M16 12L10 18V6L16 12Z" /></svg></span>
      <div className="pvp-plus">
        <div className="pvp-head">
          <MillidaLogo tone="plus" size={26} />
          <b>PLUS</b>
          {cheaper ? <em>{t('рубины в {n} раза дешевле', { n: formatNumber(cheaper) })}</em> : <small>{t('те же рубины, а сверху ещё награды')}</small>}
          {cheaper ? <small>{t('за вход каждый день')}</small> : null}
        </div>
        <ul>
          {chests ? <Get art={<ChestArt ready={false} tier={chest} size={30} />} n={'+' + formatNumber(chests)} name={plural(chests, t('сундук'), t('сундука'), t('сундуков'))} /> : null}
          {plus.shards ? <Get art={<Shard size={26} />} n={'+' + formatNumber(plus.shards)} name={plural(plus.shards, t('осколок'), t('осколка'), t('осколков'))} /> : null}
          <Get art={<svg viewBox="0 0 24 24" width={26} height={26} fill="var(--a)"><path d="M3 3h8l10 10-8 8L3 11V3zm4.5 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z" /></svg>} n={'−' + tierPct('PLUS') + '%'} name={t('на вещи и наборы')} />
        </ul>
      </div>
      <div className="pvp-buy">
        <PlusPrice tier="PLUS" />
        <button type="button" className="pv-main is-plus" data-track="plus_vs_packs" onClick={() => onBuy('PLUS')}>
          <b>{t('Купить {tier}', { tier: 'PLUS' })}</b>
        </button>
      </div>
      <span className="mk-px-ring" aria-hidden="true" />
    </div>
  )
}
