import { createPortal } from 'react-dom'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualRows } from './useVirtualRows'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { intlTag, t, useT } from '../../i18n'
import { LOOK_EVENT, applyCatalogCape, loadCosmeticCatalog, loadCosmeticOwned, loadWardrobe, type CosmeticItem, type MojangCape } from '../../lib/gameProfile'
import { hoverFx, hoverTry, hoverTryProps, tryAway, tryNow } from '../../lib/shopTry'
import { wearNow } from '../../state/wearIntent'
import { takeOff } from '../../lib/takeOff'
import { useShopPick } from '../../state/shopPick'
import { lookSlotOf, useShopLook, type LookSlot } from '../../state/shopLook'
import { useShopTab, type ItemSort } from '../../state/shopTab'
import { WardrobeIcon, WardrobeSearch } from './WardrobeBar'
import { CAT_OF, catAnchor, ITEM_CATEGORIES, type Cat } from './wardrobeLayout'
import { showToast } from '../../state/ui'
import { EFFECTS_CHANGED, equipEffect, loadEffects, withWorn, type EffectCard, type EffectKind, type EffectShelf } from './effectsData'
import { normRarity, rarityRank } from './rarity'
import { recommend } from '../../lib/recommend'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import { OwnBadge, SubBadge, useWorn, WearBtn } from './WearBtn'
import { showPlus } from '../../state/plusFlow'
import { usePlus } from '../../state/plus'
import { hasMillidaAccount } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { chestOf, openChest } from './chestOnly'
import { FxCanvas } from './fx/FxCanvas'
import { CapeFace } from './CapeFace'
import { FlatFigure } from '../character/FlatFigure'
import { loadMojangCapes } from '../../lib/capeText'
import '../../styles/pixel/rarity-ladder.css'
import type { ItemRef, Rarity, ShopSource } from '../../lib/rubies'
import { buyWay } from './buyWay'
import type { TodayActs } from './Today'
import '../../styles/pixel/shop-items.css'

/**
 * Раздел «Предметы» как Avatar Shop (владелец 18.12.2026, макет v9/mock-items): сегмент «Магазин | Мои вещи»,
 * категории в шапке, поиск и сортировка в разделе, квадратные карточки на цвете редкости. Нажатие выбирает
 * вещь: фигура справа примеряет её, под ней «Купить» и «Надеть». Скины, наборы и сундуки — отдельными разделами.
 * Оплату карточка не трогает: «Купить» зовёт прежний acts.onBuy.
 */
const TRY_SLOT: Partial<Record<Cat, LookSlot>> = { cape: 'cape', wings: 'wings', back: 'back', hat: 'hat', pet: 'pet', fx: 'aura' }
/** Куда вещь встаёт при примерке: по месту на теле, а не по категории (плащ в слоте «Спина» надевается как спинной). */
const trySlot = (e: { cat: Cat; name?: string; item?: { slot: string }; fx?: unknown }): LookSlot | undefined => (e.item ? lookSlotOf(e.item.slot, e.name) ?? TRY_SLOT[e.cat] : TRY_SLOT[e.cat])

interface Entry {
  id: string
  /** Код для надевания и сравнения с надетым. */
  base: string
  cat: Cat
  name: string
  rarity: Rarity
  price: number
  owned: boolean
  preview: string | null
  released: string
  /** Покупки за 30 дней (служба); нет поля — 0. */
  sales: number
  plus: boolean
  newyear: boolean
  item?: CosmeticItem
  fx?: { kind: EffectKind; style: string }
  /** Плащ из каталога Mojang или Millida: надевается отдельным путём, без модели. */
  cape?: { id: string; url: string }
  /** Только из ящиков (shop/chestOnly): код ящика вместо цены; '' — ящик не назван. */
  chest?: string | null
  /** Лавка подписки: какому тарифу продаётся. */
  lavka?: 'PLUS' | 'DIAMOND'
  /** Вещь подписки: чья она и до какого числа твоя; `ended` — подписка кончилась, вещь ушла. */
  sub?: { tier: 'PLUS' | 'DIAMOND'; until?: string; ended?: boolean }
}

const SORTS: { id: ItemSort; name: () => string }[] = [
  { id: 'rec', name: () => t('Рекомендуем') },
  { id: 'pop', name: () => t('Популярные') },
  { id: 'new', name: () => t('Новые') },
  { id: 'rar', name: () => t('Редкость') },
  { id: 'asc', name: () => t('Цена ↑') },
  { id: 'desc', name: () => t('Цена ↓') },
]

function SortSelect({ sort, onSort }: { sort: ItemSort; onSort: (s: ItemSort) => void }) {
  const t = useT()
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null)
  useEffect(() => {
    if (!at) return
    menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    const off = (e: Event) => {
      if (!(e.target instanceof Node) || (!menu.current?.contains(e.target) && !btn.current?.contains(e.target))) setAt(null)
    }
    document.addEventListener('pointerdown', off)
    document.addEventListener('focusin', off)
    document.addEventListener('scroll', off, true)
    const onResize = () => setAt(null)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', off)
      document.removeEventListener('focusin', off)
      document.removeEventListener('scroll', off, true)
      window.removeEventListener('resize', onResize)
    }
  }, [at])
  const close = () => { setAt(null); btn.current?.focus({ preventScroll: true }) }
  const cur = SORTS.find((x) => x.id === sort) ?? SORTS[0]!
  return (
    <>
      <button ref={btn} type="button" className="wd-b wd-sort" aria-haspopup="listbox" aria-expanded={!!at}
        data-track="wardrobe_sort" data-nosound onClick={(e) => {
          if (at) return setAt(null)
          const r = e.currentTarget.getBoundingClientRect()
          const width = Math.min(208, innerWidth - 16)
          const above = r.top - 14
          const below = innerHeight - r.bottom - 14
          const up = below < 252 && above > below
          const maxHeight = Math.min(252, up ? above : below)
          if (maxHeight <= 0) return
          setAt({ left: Math.max(8, Math.min(r.left, innerWidth - width - 8)), top: up ? r.top - 6 - maxHeight : r.bottom + 6, width, maxHeight })
        }}>
        <span className="wd-label">{cur.name()}</span><WardrobeIcon name="down" />
        <span className="mk-px-ring" aria-hidden="true" />
      </button>
      {at && createPortal(
        <div ref={menu} className="wd-menu" role="listbox" aria-label={t('Порядок')} style={{ left: at.left, top: at.top, width: at.width }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
              return
            }
            if (e.key === 'Tab') { close(); return }
            const options = Array.from(e.currentTarget.querySelectorAll('button'))
            const index = options.indexOf(document.activeElement as HTMLButtonElement)
            const next = e.key === 'ArrowDown' ? Math.min(options.length - 1, index + 1)
              : e.key === 'ArrowUp' ? Math.max(0, index - 1)
              : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : -1
            if (next >= 0) { e.preventDefault(); options[next]?.focus() }
          }}>
          <div className="wd-options" style={{ maxHeight: at.maxHeight }}>
            {SORTS.map((x) => (
              <button type="button" key={x.id} role="option" tabIndex={x.id === sort ? 0 : -1} aria-selected={x.id === sort}
                className={'wd-opt' + (x.id === sort ? ' on' : '')} data-track={'wardrobe_sort_' + x.id} data-nosound
                onClick={() => { onSort(x.id); close() }}>{x.name()}</button>
            ))}
          </div>
          <span className="mk-px-ring" aria-hidden="true" />
        </div>, document.body,
      )}
    </>
  )
}

const NEWYEAR = /new.?year|winter|xmas|christmas|holiday/i

/** Цена для сортировки: вещь из ящика дороже любой продажной («Цена ↑» — в конце, «Цена ↓» — в начале). */
const cost = (e: Entry) => (e.chest != null ? Infinity : e.price)

const ref = (c: CosmeticItem): ItemRef => ({
  code: c.id,
  name: c.name,
  slot: c.slot,
  rarity: normRarity(c.rarity) ?? 'COMMON',
  preview: c.preview ?? null,
  ...(c.variants?.[0]?.name && c.baseId ? { variant: c.variants[0].name } : null),
  ...(c.caseOnly ? { caseOnly: true } : null),
  ...(c.caseCode ? { caseCode: c.caseCode } : null),
})

interface Hand {
  enter: (e: Entry) => void
  leave: () => void
  pick: (e: Entry) => void
  wear: (e: Entry) => void
  buy: (e: Entry) => void
}

const CatalogCard = memo(function CatalogCard({ e, index, on, worn, mine, locked, hand }: { e: Entry; index: number; on: boolean; worn: boolean; mine: boolean; locked: boolean; hand: Hand }) {
  const t = useT()
  const flat = !!e.fx || !!e.cape
  const item = useMemo(() => (flat ? undefined : ref(e.item!)), [e, flat])
  const btnRef = useMemo(() => (flat ? undefined : hoverTryProps(e.id).ref), [e.id, flat])
  return (
    <ShopItemCard
      item={item}
      art={e.cape ? <CapeFace url={e.cape.url} /> : e.fx ? <span className="sic-fxclip"><FxCanvas kind={e.fx.kind} style={e.fx.style} /></span> : undefined}
      name={e.name}
      rarity={e.rarity}
      selected={on}
      worn={worn}
      pressed={on}
      index={index}
      kind={e.fx ? 'effect' : 'item'}
      dataId={e.id}
      btnRef={btnRef}
      onEnter={(pt) => pt === 'mouse' && hand.enter(e)}
      onLeave={(pt) => pt === 'mouse' && hand.leave()}
      onPick={() => hand.pick(e)}
      hint={e.owned ? undefined : t('Примерить')}
      act={
        e.owned ? (
          <WearBtn worn={worn} fixed={!!e.cape} size="sm" track="shop_tile_wear" onClick={() => hand.wear(e)} />
        ) : e.sub?.ended ? (
          <CardBtn track="shop_tile_sub_back" id={e.id} onClick={() => showPlus(e.sub!.tier, 'term')}>
            {t('Вернуть с {tier}', { tier: e.sub.tier })}
          </CardBtn>
        ) : e.chest != null ? (
          <CardBtn track="shop_tile_chest" id={e.id} onClick={() => chestFor(e.chest!)}>
            <PxIcon name="chest" size={18} />
            {t('Из сундука')}
          </CardBtn>
        ) : (
          <CardBtn track="shop_tile_buy" id={e.id} onClick={() => hand.buy(e)}>
            {locked ? <PxIcon name="lock" size={16} /> : <Ruby size={18} />}
            {e.price.toLocaleString(intlTag())}
          </CardBtn>
        )
      }
      extra={e.sub?.until ? <SubBadge tier={e.sub.tier} until={e.sub.until} /> : worn || (e.owned && !mine) ? <OwnBadge worn={worn} /> : null}
    />
  )
})

const SKELETONS = Array.from({ length: 10 }, (_, i) => <span key={'s' + i} className="skel si-skel" aria-hidden="true" />)

/** Раздел вещей: заголовок и своя сетка. В DOM только видимые ряды и запас, картинки и 3D лениво. */
function ItemGroup({ id, label, list, sel, isWorn, mine, tier, hand }: { id: Cat; label: string; list: Entry[]; sel: string; isWorn: (e: Entry) => boolean; mine: boolean; tier: string | null | undefined; hand: Hand }) {
  const t = useT()
  const v = useVirtualRows(list.length, { minCol: 170, gap: 12, overscan: 3, guess: 262, kin: 'items' })
  // The number counts from the start of the section. Counted from the first drawn row it changed for every card with each row
  // scrolled, and forty cards were built anew.
  return (
    <div id={catAnchor(id)} className="si-group">
      <div className="sh-head wd-catalog-head"><h2>{t(label)}</h2></div>
      <div ref={v.ref} className="si-grid" role="list" style={{ paddingTop: v.padTop, paddingBottom: v.padBottom }}>
        {list.length
          ? list.slice(v.from, v.to).map((e, i) => <CatalogCard key={e.id} e={e} index={(v.from + i) % 10} on={e.id === sel} worn={isWorn(e)} mine={mine} locked={lockedFor(e, tier)} hand={hand} />)
          : SKELETONS}
      </div>
    </div>
  )
}

/** Ящик вещи: у гостя ящиков в ленте нет, сначала вход. */
/** Вещь Лавки чужого тарифа: купить её нельзя, пока нет подписки. */
const lockedFor = (e: Entry, own: string | null | undefined) => !!e.lavka && own !== 'DIAMOND' && own !== e.lavka

const chestFor = (code: string) => (hasMillidaAccount() ? openChest(code) : showLogin())

/** `bySales` — новый порядок магазина: внутри разделов по продажам. Контрольной группе опыта остаётся «Рекомендуем». */
export function ItemsCatalog({ acts, bySales = true }: { acts: TodayActs; bySales?: boolean }) {
  const t = useT()
  const [items, setItems] = useState<Entry[] | null>(null)
  const [shelves, setShelves] = useState<EffectShelf[]>([])
  const [fxIn, setFxIn] = useState(false)
  const [capes, setCapes] = useState<MojangCape[]>([])
  const [capeOn, setCapeOn] = useState('')
  const tier = usePlus((s) => s.tier)
  // Надетое сейчас: «Надето» на карточке и «Снять/Надеть» под фигурой.
  const worn = useWorn()
  const mine = useShopTab((s) => s.tab === 'mine')
  const setCounts = useShopTab((s) => s.setCounts)
  const q = useShopTab((s) => s.q)
  const setQ = useShopTab((s) => s.setQ)
  const [sort, setSort] = useState<ItemSort>(mine || !bySales ? 'rec' : 'pop')
  const [sel, setSel] = useState('')
  // Смена кнопки «Гардероба»: выбранная вещь прошлой ленты не тянется в панель (P2-1).
  useEffect(() => {
    setSel('')
    setSort(mine || !bySales ? 'rec' : 'pop')
    useShopLook.setState({ tried: {} })
    useShopPick.getState().set(null)
  }, [mine, bySales])
  const [busyFx, setBusyFx] = useState('')

  useEffect(() => {
    let alive = true
    let tries = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const load = (): Promise<void> =>
      Promise.all([loadCosmeticCatalog(), loadCosmeticOwned().catch((): Awaited<ReturnType<typeof loadCosmeticOwned>> => ({ items: [] }))])
        .then(([cat0, own]) => {
          if (!alive) return
          const owned = new Set(own.items)
          const ended = new Set(own.ended)
          const seen = new Set<string>()
          const out: Entry[] = []
          for (const c of cat0.items || []) {
            const base = c.baseId ?? c.id
            // Всё, что названо плащом, лежит в «Плащах», даже если слот «Спина» (QA-1 п.19).
            const cc0 = CAT_OF[c.slot]
            // Крылья по названию, даже если слот «Спина» (QA-2 N14), плащи — так же.
            const cc = cc0 === 'back' && /плащ|накидк|мантия|\bcape\b|cloak/i.test(c.name) ? ('cape' as Cat) : cc0 === 'back' && /крыль|wings?\b/i.test(c.name) ? ('wings' as Cat) : cc0
            if (!cc && import.meta.env.DEV && c.model && c.slot !== 'EFFECT' && c.slot !== 'BANNER') console.warn('[wardrobe] вещь без категории:', c.id, c.slot)
            if (!cc || c.staffOnly || (!c.model && c.slot !== 'EMOTE') || seen.has(base)) continue
            seen.add(base)
            const have = (cat0.items || []).some((x) => (x.baseId ?? x.id) === base && owned.has(x.id)) || owned.has(base)
            // Вещь с моделью, но без текстуры рисуется серой болванкой (плащи MILLIDA_*): в продаже её нет, у владельца — остаётся (как в службе, PR #507).
            if (!c.texture && c.model && c.slot !== 'EMOTE' && c.slot !== 'EFFECT' && !have) {
              if (import.meta.env.DEV) console.warn('[wardrobe] платная вещь без текстуры скрыта:', c.id, c.name)
              continue
            }
            const free = c.channel === 'FREE' || c.access === 'FREE'
            // Реликвия и «только из ящиков» не продаются: цены нет, вместо «Купить» — «Открыть сундук».
            const chest = chestOf({ rarity: normRarity(c.rarity), caseOnly: c.caseOnly, caseCode: c.caseCode, channel: c.channel, access: c.access })
            out.push({
              id: c.id,
              base,
              cat: cc,
              name: c.name,
              rarity: normRarity(c.rarity) ?? 'COMMON',
              price: free || chest !== null ? 0 : c.priceRubies ?? 0,
              chest,
              owned: have || free,
              preview: c.preview ?? c.variants?.find((v) => v.preview)?.preview ?? null,
              released: c.releasedAt ?? '',
              sales: c.sold30d ?? c.sales30d ?? 0,
              plus: /PLUS/i.test(c.access + ' ' + (c.channel ?? '')) || !!c.calendar,
              newyear: (c.tags ?? []).some((x) => NEWYEAR.test(x)),
              item: c,
              lavka: c.subShop,
              sub: c.subOnly && !free && (have ? !!own.until?.[base] : ended.has(base)) ? { tier: c.subOnly, until: own.until?.[base], ended: !have } : undefined,
            })
          }
          setItems(out)
        })
        .catch(() => {
          if (!alive) return
          // Сеть моргнула: каталог не остаётся пустым навсегда (в ленте оставались одни эффекты) — три повтора, дальше «Не удалось загрузить».
          if (tries++ < 3) retry = setTimeout(() => void load(), 1500 * tries)
          else setItems((was) => was ?? [])
        })
    void load()
    void loadEffects().then((l) => alive && setShelves(l)).catch(() => {}).finally(() => alive && setFxIn(true))
    const again = () => void load()
    const fxAgain = () => void loadEffects().then((l) => alive && setShelves(l)).catch(() => {})
    window.addEventListener('m-look-changed', again)
    window.addEventListener(EFFECTS_CHANGED, fxAgain)
    return () => {
      alive = false
      if (retry) clearTimeout(retry)
      window.removeEventListener('m-look-changed', again)
      window.removeEventListener(EFFECTS_CHANGED, fxAgain)
    }
  }, [acts.balance])

  // «Мои вещи»: плащи Mojang и Millida с аккаунта среди плащей; надетый плащ видно по текстуре.
  useEffect(() => {
    if (!mine) return
    let alive = true
    const read = () => void loadWardrobe().then((w) => alive && setCapeOn(w.active.capeUrl || '')).catch(() => {})
    void loadMojangCapes().then((l) => alive && setCapes(l.items || [])).catch(() => {})
    read()
    window.addEventListener(LOOK_EVENT, read)
    return () => {
      alive = false
      window.removeEventListener(LOOK_EVENT, read)
    }
  }, [mine])

  const all = useMemo<Entry[]>(() => {
    const fx: Entry[] = shelves.flatMap((s) =>
      s.items.map((c: EffectCard) => ({
        id: 'fx:' + c.code, base: c.code, cat: 'fx' as Cat, name: c.name, rarity: c.rarity, price: c.price || 0, owned: c.owned || !c.price, preview: null, released: '', sales: 0, plus: c.plus, newyear: false, fx: { kind: s.kind, style: c.style },
      })),
    )
    const cp: Entry[] = !mine || items === null ? [] : capes.map((c) => ({ id: 'cape:' + c.id, base: 'cape:' + c.id, cat: 'cape' as Cat, name: c.name, rarity: 'EPIC' as Rarity, price: 0, owned: true, preview: null, released: '', sales: 0, plus: false, newyear: false, cape: { id: c.id, url: c.url } }))
    return [...(items ?? []), ...fx, ...cp]
  }, [items, shelves, capes, mine])
  const wornFx = useMemo(() => new Set(shelves.flatMap((s) => s.items.filter((i) => i.equipped).map((i) => 'fx:' + i.code))), [shelves])
  const isWorn = useCallback((e: Entry) => (e.cape ? !!capeOn && capeOn === e.cape.url : e.fx ? wornFx.has(e.id) : worn.has(e.base)), [worn, wornFx, capeOn])

  // Магазин — только то, что продаётся; бесплатное (визуалы и т.п.) выдано всем и лежит в «Моих вещах» (владелец 18.12.2026).
  // Бесплатные визуальные эффекты в продаже не лежат: платными остаются только убийства и серии (владелец 18.12.2026).
  // «Мои вещи»: дубли убираются только по одному коду (seen по базе при загрузке); вещи с одним названием и разными кодами — разные покупки, различает плашка редкости.
  const inSeg = useMemo(() => all.filter((e) => (mine ? e.owned || !!e.sub?.ended : (e.price > 0 || e.chest != null) && (!e.fx || /^FX_(KILL|STREAK)_/.test(e.base)))), [all, mine])
  const counts = useMemo(() => {
    const m: Partial<Record<Cat, number>> = {}
    for (const e of inSeg) m[e.cat] = (m[e.cat] ?? 0) + 1
    return m
  }, [inSeg])
  // Счётчики категорий уходят в плавающие якоря экрана (и в «Магазине», и в «Моих вещах»).
  useEffect(() => {
    if (items !== null) setCounts(counts as Record<string, number>)
  }, [items, counts, setCounts])

  // Разделы вещей идут лентой один за другим (владелец 23.12.2026: «до шапок дошёл, дальше не пролистывается»): кнопка полосы
  // везёт к разделу, а не прячет остальные. Поиск и порядок действуют внутри каждого.
  const needle = q.trim().toLowerCase()
  const groups = useMemo(() => {
    const fresh = (a: Entry, b: Entry) => b.released.localeCompare(a.released)
    const pop = (a: Entry, b: Entry) => b.sales - a.sales || fresh(a, b)
    const order = (f: Entry[]) => {
      if (sort === 'rec') return recommend(f, { sales: (e) => e.sales, released: (e) => e.released, rank: (e) => rarityRank(e.rarity), epicRank: rarityRank('EPIC') })
      return f.sort(
        sort === 'asc' ? (a, b) => cost(a) - cost(b) || pop(a, b) : sort === 'desc' ? (a, b) => cost(b) - cost(a) || pop(a, b) : sort === 'rar' ? (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || pop(a, b) : sort === 'pop' ? pop : (a, b) => fresh(a, b) || rarityRank(b.rarity) - rarityRank(a.rarity),
      )
    }
    // Эффекты убийства и серий — первыми в своём разделе: продаж по ним служба не считает, и за 35 частицами их не видно.
    const lead = (f: Entry[]) => (sort === 'rec' || sort === 'pop' ? [...f.filter((e) => e.fx), ...f.filter((e) => !e.fx)] : f)
    return ITEM_CATEGORIES.map((c) => ({ ...c, list: lead(order(inSeg.filter((e) => e.cat === c.id && (!needle || e.name.toLowerCase().includes(needle))))) }))
  }, [inSeg, needle, sort])
  // Пока вещи едут, разделы витрины уже стоят скелетонами: к ним можно прыгнуть.
  const shown = groups.filter((g) => g.list.length || (!mine && !needle && (items === null || (g.id === 'fx' && !fxIn))))

  const picked = all.find((e) => e.id === sel) ?? null
  const showOn = useCallback((e: Entry | null) => {
    if (e?.cape) return
    if (!e) {
      hoverTry(null)
      hoverFx(null)
    } else if (e.fx) {
      hoverTry(null)
      hoverFx({ ...e.fx, rarity: e.rarity })
    } else {
      hoverFx(null)
      hoverTry(e.id)
    }
  }, [])
  const choose = (e: Entry) => {
    setSel(e.id)
    showOn(e)
    // Нажатие ставит вещь в её слот примерочной под фигурой (крылья, за спиной, шапка, питомец, аура).
    const slot = e.fx && e.fx.kind !== 'aura' ? undefined : trySlot(e)
    if (slot && (e.item || e.fx?.kind === 'aura')) useShopLook.getState().put({ slot, item: e.item ? ref(e.item) : { code: e.id, name: e.name, slot: 'AURA', rarity: e.rarity, preview: null }, price: e.price, owned: e.owned, fx: e.fx })
  }

  // «Мои вещи»: клик по своей вещи надевает её (можно несколько, разные места на теле), повторный клик снимает.
  const toggleWear = (e: Entry) => {
    if (e.cape) {
      void applyCatalogCape(e.cape.id)
        .then(() => {
          setCapeOn(e.cape!.url)
          showToast(t('Плащ надет'), 'ok')
          window.dispatchEvent(new Event(LOOK_EVENT))
        })
        .catch(() => showToast(t('Не удалось надеть'), 'error'))
      return
    }
    choose(e)
    if (!e.owned) return
    if (!hasMillidaAccount()) return showLogin()
    if (e.fx) return void wearFx(e)
    if (isWorn(e)) {
      const slot = trySlot(e)
      void takeOff(e.base).then((ok) => ok && slot && useShopLook.getState().drop(slot))
    } else wearNow([{ code: e.id }], { quiet: true })
  }

  // «Мои вещи»: фигура сразу одета в то, что надето, а не пуста.
  const dressedFromWorn = useRef(false)
  useEffect(() => {
    if (!mine) {
      dressedFromWorn.current = false
      return
    }
    if (dressedFromWorn.current || !items || !worn.size) return
    dressedFromWorn.current = true
    for (const e of items) {
      const slot = e.fx ? undefined : trySlot(e)
      // Надетая расцветка лежит в списке как «КОД~цвет»: сверяем и по базе, и по расцветке.
      const on = worn.has(e.base) || worn.has(e.id) || [...worn].some((w) => w.startsWith(e.base + '~'))
      if (slot && e.item && on && !useShopLook.getState().tried[slot]) useShopLook.getState().put({ slot, item: ref(e.item), price: e.price, owned: true })
    }
  }, [mine, items, worn])

  const wearFx = useCallback(
    async (e: Entry) => {
      if (!e.fx) return
      setBusyFx(e.id)
      const on = !wornFx.has(e.id)
      try {
        await equipEffect(e.fx.kind, on ? e.base : null)
        setShelves((l) => withWorn(l, e.fx!.kind, on ? e.base : null))
      } catch {
        showToast(t('Не получилось, попробуй ещё раз'), 'error')
      } finally {
        setBusyFx('')
      }
    },
    [wornFx, t],
  )

  // Цена на карточке: вещь встаёт на фигуру, и открывается окно покупки. Чем покупается — решает buyWay: у эффектов убийства и серий ручка своя.
  const order = (e: Entry) => {
    const way = buyWay({ ...e, locked: lockedFor(e, tier) })
    if (way === 'sub') return showPlus(e.lavka!)
    if (way === 'chest') chestFor(e.chest!)
    else if (way === 'effect') acts.onBuyFx({ code: e.base, style: e.fx!.style, kind: e.fx!.kind, name: t(e.name), rarity: e.rarity, price: e.price })
    else if (way === 'item') acts.onBuy({ item: ref(e.item!), price: e.item!.priceRubies ?? 0, basePrice: e.item!.priceRubies ?? 0, discountPct: 0, owned: false, leavesAt: '' }, 'wardrobe' as ShopSource)
  }
  const buy = (e: Entry) => {
    choose(e)
    order(e)
  }

  // Карточки перерисовываются, только когда сменилось их содержимое, поэтому обработчики у них постоянные, а действия — свежие.
  const acting = useRef({ enter: showOn, leave: () => {}, pick: choose, wear: choose, buy: choose })
  acting.current = { enter: showOn, leave: () => showOn(picked), pick: mine ? toggleWear : choose, wear: toggleWear, buy }
  const hand = useMemo<Hand>(() => ({ enter: (e) => tryNow(() => acting.current.enter(e)), leave: () => tryAway(() => acting.current.leave()), pick: (e) => acting.current.pick(e), wear: (e) => acting.current.wear(e), buy: (e) => acting.current.buy(e) }), [])

  // Под фигуру справа: имя, цена и кнопки выбранной вещи.
  const setPick = useShopPick((s) => s.set)
  const pickWorn = picked ? isWorn(picked) : false
  const pickBusy = picked ? acts.busy === picked.id || busyFx === picked.id : false
  // Вещь под фигурой могла прийти с верхней полки: сетка снимает только свой выбор.
  const mineToClear = useRef(false)
  useEffect(() => {
    useShopPick.setState({ release: () => { mineToClear.current = false; setSel('') } })
    return () => useShopPick.setState({ release: undefined })
  }, [])
  useEffect(() => {
    if (!picked) {
      if (mineToClear.current) setPick(null)
      mineToClear.current = false
      return
    }
    mineToClear.current = true
    const way = buyWay({ ...picked, locked: lockedFor(picked, tier) })
    setPick({
      id: picked.id,
      name: picked.name,
      rarity: picked.rarity,
      price: picked.price,
      owned: picked.owned,
      worn: pickWorn,
      busy: pickBusy,
      onBuy: way && way !== 'chest' ? () => order(picked) : undefined,
      onChest: picked.chest != null && !picked.owned ? () => chestFor(picked.chest!) : undefined,
      onWear: picked.owned && !picked.cape ? (picked.fx ? () => void wearFx(picked) : pickWorn ? () => void takeOff(picked.base).then((ok) => ok && trySlot(picked) && useShopLook.getState().drop(trySlot(picked)!)) : () => wearNow([{ code: picked.id }], { quiet: true })) : undefined,
    })
  }, [picked, pickWorn, pickBusy, acts, setPick, wearFx, tier])
  useEffect(() => () => setPick(null), [setPick])

  return (
    <section id={mine ? 'shop-items-mine' : 'shop-items'} className="sv-sec si-sec" data-section="items">
      <div className="wd-tools">
        <SortSelect sort={sort} onSort={setSort} />
        <WardrobeSearch value={q} onChange={setQ} label={t('Поиск')} track="wardrobe_search_clear" />
      </div>
      {shown.map((g) => (
        <ItemGroup key={g.id} id={g.id} label={g.label} list={g.list} sel={sel} isWorn={isWorn} mine={mine} tier={tier} hand={hand} />
      ))}
      {mine && items === null ? <div className="si-grid">{SKELETONS}</div> : null}
      {items && !shown.length ? (
        <div className="si-empty">
          <FlatFigure url="/skins/steve.png" slim={false} height={150} />
          <b>{t('Ничего не нашли')}</b>
        </div>
      ) : null}
    </section>
  )
}
