import { useEffect, useState } from 'react'
import { loadCosmeticCatalog, loadCosmeticOwned, type CosmeticItem } from '../../lib/gameProfile'
import { CardRail, catalogCards, type TodayActs } from './Today'
import { DayClock } from './SetsV2'
import { collectionMembers, loadCollections, type ShopCollection } from './collectionData'
import { useShopSale } from '../../state/shopSale'
import { useLocale, useT } from '../../i18n'
import { plural } from '../../lib/format'
import { RARITY_TONE, normRarity, rarityRank } from './rarity'
import { ItemShot } from './Today'
import { faceFirst, offerBases } from './showcase'
import type { ShopCard, ShopDay, ShopSource } from '../../lib/rubies'

const MIN_ITEMS = 3

export function CollectionsSection({ acts, day, only }: { acts: TodayActs; day: ShopDay | null; /** Одна коллекция вместо всех. */ only?: string }) {
  const locale = useLocale()
  const sale = useShopSale()
  const [collections, setCollections] = useState<ShopCollection[]>([])
  const [catalog, setCatalog] = useState<CosmeticItem[]>([])
  const [owned, setOwned] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    void Promise.all([loadCollections(), loadCosmeticCatalog()])
      .then(([list, cat]) => {
        if (!alive) return
        setCollections(list)
        setCatalog(cat.items)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [sale, locale])
  useEffect(() => {
    if (acts.busy || !collections.length) return
    let alive = true
    void loadCosmeticOwned()
      .then((r) => alive && setOwned(new Set(r.items)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [acts.busy, collections.length])
  const faces = faceFirst(catalog, owned, offerBases(day))
  const shown = collections
    .filter((c) => !only || c.id === only)
    .map((c) => ({ c, cards: catalogCards(collectionMembers(c, faces), owned) }))
    .filter((x) => x.cards.length >= MIN_ITEMS)
  if (!shown.length) return null
  return (
    <>
      {shown.map(({ c, cards }) => (
        <section key={c.id} id={'shop-coll-' + c.id} className="sv-sec" data-section="collection" data-id={c.id}>
          <CollectionHero c={c} cards={cards} acts={acts} />
          <CardRail cards={cards} acts={acts} label={c.title} />
        </section>
      ))}
    </>
  )
}

/** Зимние коллекции — со снегом на баннере. */
const WINTER = /зим|снег|нов(ый|ого)\s*год|winter|snow|christmas|xmas|new\s*year/i
const HERO_N = 3

/**
 * Баннер коллекции: имя, таймер, число вещей и три самые редкие вещи на игроке.
 * Клик по вещи — та же покупка, что в ряду под баннером.
 */
function CollectionHero({ c, cards, acts }: { c: ShopCollection; cards: [ShopCard, ShopSource][]; acts: TodayActs }) {
  const t = useT()
  const top = [...cards].sort((a, b) => rarityRank(normRarity(b[0].item.rarity)) - rarityRank(normRarity(a[0].item.rarity))).slice(0, HERO_N)
  // Самая редкая — в центре и крупнее.
  const order = top.length === HERO_N ? [top[1], top[0], top[2]] : top
  const tone = RARITY_TONE[normRarity(top[0]?.[0].item.rarity) ?? 'COMMON']
  const n = cards.length
  return (
    <div className={'cl-hero' + (WINTER.test(c.title + ' ' + c.id) ? ' is-winter' : '')} style={{ ['--cl-tone' as string]: tone }}>
      <span className="cl-snow" aria-hidden="true" />
      <span className="cl-drift" aria-hidden="true" />
      <div className="cl-hero-text">
        <span className="cl-kicker">{t('Коллекция')}</span>
        <h2>{c.title}</h2>
        <div className="cl-hero-meta">
          {c.to ? <DayClock to={c.to} /> : null}
          <span className="cl-count">
            <b>{n}</b> {plural(n, t('вещь'), t('вещи'), t('вещей'))}
          </span>
        </div>
      </div>
      <div className="cl-hero-items">
        {order.map(([card, source], i) => (
          <button
            key={card.item.code}
            type="button"
            className={'cl-hero-it' + (order.length === HERO_N && i === 1 ? ' is-main' : '')}
            style={{ ['--it-tone' as string]: RARITY_TONE[normRarity(card.item.rarity) ?? 'COMMON'] }}
            aria-label={card.item.name}
            disabled={acts.busy === card.item.code}
            data-track="shop_collection_hero"
            onClick={() => (card.owned ? acts.onWear(card.item) : acts.onBuy(card, source))}
          >
            <ItemShot item={card.item} big chip={false} />
            <span className="mk-px-ring" aria-hidden="true" />
          </button>
        ))}
      </div>
      <span className="mk-px-ring cl-hero-ring" aria-hidden="true" />
    </div>
  )
}
