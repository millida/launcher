import { useEffect, useState, type CSSProperties } from 'react'
import { ItemCardArt } from '../shop/ItemCardArt'
import { RARITY_NAME_SHORT, RARITY_SOLID, normRarity } from '../shop/rarity'
import { Ruby } from '../Ruby'
import { TierMark } from '../TierMark'
import { loadCosmeticCatalog, type CosmeticItem } from '../../lib/gameProfile'
import type { ItemRef, ShopCard } from '../../lib/rubies'
import { priceCut } from '../../lib/shopSale'
import type { TodayActs } from '../shop/Today'
import { usePlus } from '../../state/plus'
import { formatNumber, t, useT } from '../../i18n'
import type { Tier } from './PlusV4'
import { tierItems } from './tierItems'
import '../../styles/pixel/plus-v4.css'

/** Вещи подписки (владелец 18.12.2026). Каталог приходит и без пометок subOnly / subShop: тогда экран PLUS стоял пустым, а герой голым (25.12.2026). */
const KNOWN = {
  free: { PLUS: ['PUPPY', 'MILLIDA_CANDLE_SOMBRERO'], DIAMOND: ['MILLIDA_GREAT_DRAGON_WINGS', 'MILLIDA_STELLAR_HAT'] },
  shop: {
    PLUS: ['MILLIDA_GHOST_PIRATE_HAT', 'MILLIDA_FIREWORK_HAT', 'MILLIDA_TIGER_HELMET', 'MILLIDA_LUNAR_DRAGON_HELMET', 'MILLIDA_ORBIT_HELMET', 'MAGMA'],
    DIAMOND: ['SOUL_VOID', 'VIP_CAPE', 'BABY_CHICKEN_CAPE', 'NY26_ICE_DRAGON'],
  },
} as const

export interface Entry {
  ref: ItemRef
  price: number
  /** Идёт скидка магазина: прежняя цена и процент. */
  cut?: { was: number; pct: number } | null
  /** Продажи за 30 дней: порядок витрины лавки при равной редкости и цене. */
  sales?: number
}

function refOf(i: CosmeticItem): Entry {
  // Вещь с расцветками выдаётся и рисуется расцветкой («КОД~имя»): у голого кода текстуры нет — отсюда битые вещи при примерке.
  const v = i.variants?.find((x) => x.name && x.preview) ?? i.variants?.[0]
  return {
    ref: {
      code: i.id,
      name: i.name,
      slot: i.slot,
      rarity: normRarity(v?.rarity ?? i.rarity) ?? 'LEGENDARY',
      preview: v?.preview ?? i.preview ?? null,
      ...(v?.name ? { variant: v.name } : {}),
    },
    price: i.priceRubies ?? v?.price ?? 0,
    cut: priceCut(i),
    sales: i.sales30d ?? 0,
  }
}

export interface SubData {
  free: Record<Tier, Entry[]>
  shop: Record<Tier, Entry[]>
  ready: boolean
  failed?: boolean
}

const EMPTY: SubData = { free: { PLUS: [], DIAMOND: [] }, shop: { PLUS: [], DIAMOND: [] }, ready: false }

/** Вещи блоков «Бесплатно с подпиской» и «Лавка»: по полям службы subOnly / subShop, без них — по кодам владельца. */
export function useSubData() {
  const [d, setD] = useState<SubData>(EMPTY)
  const [request, retry] = useState(0)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    setD(EMPTY)
    const load = (attempt: number) => {
      void loadCosmeticCatalog().then((c) => {
        if (!alive) return
        if (!c.items.length) throw new Error('Empty catalog')
        const pick = (field: 'subOnly' | 'subShop', tier: Tier, codes: readonly string[]) =>
          tierItems(c.items, field, tier, codes).map(refOf)
        setD({
          free: { PLUS: pick('subOnly', 'PLUS', KNOWN.free.PLUS), DIAMOND: pick('subOnly', 'DIAMOND', KNOWN.free.DIAMOND) },
          shop: { PLUS: pick('subShop', 'PLUS', KNOWN.shop.PLUS), DIAMOND: pick('subShop', 'DIAMOND', KNOWN.shop.DIAMOND) },
          ready: true,
        })
      }).catch(() => {
        if (!alive) return
        if (attempt < 2) timer = setTimeout(() => load(attempt + 1), 900 * (attempt + 1))
        else setD({ ...EMPTY, ready: true, failed: true })
      })
    }
    load(0)
    // Без сети запрос может висеть до своего срока: через 20 с вместо скелетонов — «Повторить»; ответ придёт позже — вещи встанут.
    const late = setTimeout(() => setD((was) => (was.ready ? was : { ...EMPTY, ready: true, failed: true })), 20_000)
    return () => { alive = false; clearTimeout(timer); clearTimeout(late) }
  }, [request])
  return { ...d, retry: () => retry((n) => n + 1) }
}

const accent = (tier: Tier) => (tier === 'DIAMOND' ? '#3FC6FF' : '#FFC531')

/** Карточка вещи: картинка рендером ItemCardArt на цвете редкости, имя, строка действия. */
function SubCard({ e, tier, locked, foot }: { e: Entry; tier: Tier; locked?: boolean; foot: React.ReactNode }) {
  const solid = RARITY_SOLID[e.ref.rarity]
  return (
    <div className={'pv-sc' + (locked ? ' is-locked' : '')} style={{ ['--pv-rc' as string]: solid, ['--pv-a' as string]: accent(tier) } as CSSProperties}>
      <div className="pv-sc-art">
        <ItemCardArt item={e.ref} />
        <span className="pv-rar">{RARITY_NAME_SHORT[e.ref.rarity]}</span>
      </div>
      <b className="pv-sc-nm">{e.ref.name}</b>
      {foot}
      <span className="mk-px-ring" style={{ ['--px-n' as string]: '10px', ['--px-fw' as string]: '3px', ['--px-f' as string]: locked ? '#3a3d46' : solid } as CSSProperties} />
    </div>
  )
}

function Block({ title, tier, children }: { title: string; tier: Tier; children: React.ReactNode }) {
  return (
    <section className={'pv-sb' + (tier === 'DIAMOND' ? ' is-diamond' : '')}>
      <h3>
        <TierMark tier={tier} size={22} white />
        {title}
      </h3>
      <div className="pv-sb-row">{children}</div>
    </section>
  )
}

/**
 * Три блока раздела «Подписка»: «Бесплатно с подпиской» (PLUS и DIAMOND), «Лавка PLUS», «Лавка DIAMOND».
 * Без нужной подписки у карточки лавки замок и «Оформить» (покупка подписки); с подпиской — обычная покупка вещи
 * через acts.onBuy. Без acts (страница PLUS) подписчик отправляется в магазин. Купленное остаётся навсегда.
 */
export function SubBlocks({ acts, onSubscribe, onShop }: { acts?: TodayActs; onSubscribe: (tier: Tier) => void; onShop?: () => void }) {
  useT()
  const d = useSubData()
  const own = usePlus((s) => s.tier)
  const has = (need: Tier) => (need === 'PLUS' ? own === 'PLUS' || own === 'DIAMOND' : own === 'DIAMOND')
  if (!d.ready) return null
  const card = (e: Entry): ShopCard => ({ item: e.ref, price: e.price, basePrice: e.cut?.was ?? e.price, discountPct: e.cut?.pct ?? 0, owned: false, leavesAt: '' })
  const hasFree = d.free.PLUS.length || d.free.DIAMOND.length
  return (
    <div className="pv-subs">
      {hasFree ? (
        <section className="pv-sb pv-sb-free">
          <h3>{t('Бесплатно с подпиской')}</h3>
          <div className="pv-sb-free-cols">
            {(['PLUS', 'DIAMOND'] as const).map((tier) =>
              d.free[tier].length ? (
                <div key={tier} className={'pv-sb-col' + (tier === 'DIAMOND' ? ' is-diamond' : '')} style={{ ['--pv-a' as string]: accent(tier) } as CSSProperties}>
                  <span className="pv-sb-tag">
                    <TierMark tier={tier} size={22} white />
                    {tier}
                  </span>
                  <div className="pv-sb-row">
                    {d.free[tier].map((e) => (
                      <SubCard key={e.ref.code} e={e} tier={tier} foot={<span className="pv-sc-free">{t('Бесплатно')}</span>} />
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          </div>
        </section>
      ) : null}
      {(['PLUS', 'DIAMOND'] as const).map((tier) =>
        d.shop[tier].length ? (
          <Block key={tier} title={t(tier === 'PLUS' ? 'Лавка PLUS' : 'Лавка DIAMOND')} tier={tier}>
            {d.shop[tier].map((e) => {
              const open = has(tier)
              return (
                <SubCard
                  key={e.ref.code}
                  e={e}
                  tier={tier}
                  locked={!open}
                  foot={
                    open ? (
                      <button className="pv-sc-btn" data-track={'sub_shop_buy_' + tier.toLowerCase()} disabled={!!acts?.busy} onClick={() => (acts ? acts.onBuy(card(e), 'wardrobe') : onShop?.())}>
                        <Ruby size={18} />
                        {formatNumber(e.price)}
                        {e.cut ? <s>{formatNumber(e.cut.was)}</s> : null}
                      </button>
                    ) : (
                      <>
                        <span className="pv-sc-lock">{t('Только с {tier}', { tier })}</span>
                        <button className="pv-sc-btn is-sub" data-track={'sub_shop_join_' + tier.toLowerCase()} onClick={() => onSubscribe(tier)}>
                          {t('Оформить')}
                        </button>
                      </>
                    )
                  }
                />
              )
            })}
          </Block>
        ) : null,
      )}
    </div>
  )
}
