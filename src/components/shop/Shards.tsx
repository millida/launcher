import type { ItemRef, ShopCard } from '../../lib/rubies'
import { gridCols, Head, Shard } from './parts'
import { ItemCard } from './Storefront'
import type { Shop } from './ShopKit'
import { intlTag, useT } from '../../i18n'

/**
 * «За осколки» (10.12.2026): сразу после ящиков, теми же карточками, что вся витрина; цена в осколках.
 * Ящики за осколки лежат среди остальных ящиков (CasesSection). Вещи линии продаются только за осколки.
 */
export function ShardsSection({ s }: { s: Shop }) {
  const t = useT()
  const data = s.workshop
  const items = data?.workshop.items ?? []
  if (!data || !items.length) return null
  const cards: ShopCard[] = items.map((w) => ({ item: w.item, price: w.cost, basePrice: w.cost, discountPct: 0, owned: w.owned, leavesAt: '' }))
  const costOf = new Map(items.map((w) => [w.item.code, w.cost]))
  const buy = (c: ShopCard) => s.doCraft({ item: c.item as ItemRef, cost: costOf.get(c.item.code) ?? c.price })
  return (
    <div className="card sh-block" id="shop-shards" data-section="shards">
      <Head title={t('За осколки')}>
        <span className="sh-bal sd-bal">
          <Shard size={20} />
          <b>{data.shards.toLocaleString(intlTag())}</b>
        </span>
      </Head>
      <div className="sh-grid sh-row2 is-fit" style={gridCols(cards.length)}>
        {cards.map((c, i) => (
          <ItemCard key={c.item.code} card={c} source="wardrobe" i={i} shards balance={data.shards} busy={s.busy} wishlist={[]} onBuy={buy} onWish={() => {}} />
        ))}
      </div>
    </div>
  )
}
