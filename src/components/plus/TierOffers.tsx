import type { Rules } from '../../lib/rubies'
import { showPlus } from '../../state/plusFlow'
import { TierBanner } from './TierBanner'
import type { Tier } from './PlusV4'
import type { useSubData } from './SubShop'

/** Карточки PLUS и DIAMOND — одни на магазин и страницу тарифов (владелец 25.12.2026). Встают рядом, в узком месте — одна под другой. */
export function TierOffers({ data, season, selected, onSelect, onInspect, onGift, onMore }: {
  data: ReturnType<typeof useSubData>
  season?: Rules['season']
  selected?: Tier
  onSelect?: (tier: Tier) => void
  onInspect?: (tier: Tier, item: Parameters<NonNullable<Parameters<typeof TierBanner>[0]['onInspect']>>[0]) => void
  onGift: (tier: Tier) => void
  /** Короткая карточка: четыре плитки и «Ещё», она открывает страницу тарифа. */
  onMore?: (tier: Tier) => void
}) {
  return (
    <div className={'pvo-plans' + (onMore ? ' is-brief' : '')}>
      <div className="pvo-tiers">
        {(['PLUS', 'DIAMOND'] as const).map((id) => (
          <TierBanner key={id} tier={id} data={data} season={season} onGift={onGift} onMore={onMore} onBuy={(plan) => showPlus(plan, 'term')}
            selected={onSelect ? selected === id : undefined}
            onSelect={onSelect && (() => onSelect(id))}
            onInspect={onInspect && ((item) => onInspect(id, item))} />
        ))}
      </div>
    </div>
  )
}
