import { useMemo } from 'react'
import { hoverFx, hoverTry, hoverTryProps, tryAway, tryCode, tryNow } from '../../lib/shopTry'
import { intlTag, useT } from '../../i18n'
import { Shard } from './parts'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import type { Shop } from './ShopKit'
import { Shelf } from './TopShelves'

/**
 * «За осколки» сразу после сундуков, обычными карточками (владелец 10.12.2026). Магазин v8 эту полку потерял: вещи служба
 * продавала, а увидеть их было негде, и обменов стало 19 в день вместо 150–265 (отзывы 28–31.12.2026).
 */
export function ShardShelf({ s }: { s: Shop }) {
  const t = useT()
  const data = s.workshop
  const items = useMemo(() => (data?.workshop.items ?? []).filter((w) => !w.owned).sort((a, b) => a.cost - b.cost), [data])
  if (!data || !items.length) return null
  return (
    <Shelf
      id="shop-shards"
      title={t('За осколки')}
      count={items.length}
      clock={
        <span className="sh-bal sd-bal">
          <Shard size={20} />
          <b>{data.shards.toLocaleString(intlTag())}</b>
        </span>
      }
    >
      {/* Все до одной: больше этих вещей нигде не видно, а два полных ряда прятали последнюю, в маленьком окне — три. */}
      {() =>
        items.map((w, i) => {
          const code = tryCode(w.item)
          const buy = () => s.doCraft({ item: w.item, cost: w.cost })
          return (
            <ShopItemCard key={w.item.code} item={w.item} name={w.item.name} rarity={w.item.rarity} index={i} kind="shelf" dataId={w.item.code} hint={t('Обменять')}
              btnRef={hoverTryProps(code).ref}
              onEnter={(pt) => pt === 'mouse' && tryNow(() => (hoverFx(null), hoverTry(code)))}
              onLeave={(pt) => pt === 'mouse' && tryAway(() => hoverTry(null))}
              onPick={buy}
              act={
                <CardBtn track="shelf_buy_shards" id={w.item.code} disabled={s.busy === w.item.code} onClick={buy}>
                  <Shard size={18} />
                  {w.cost.toLocaleString(intlTag())}
                </CardBtn>
              }
            />
          )
        })
      }
    </Shelf>
  )
}
