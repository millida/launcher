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
import { catAnchor, ITEM_CATEGORIES, type Cat } from './wardrobeLayout'
import { showToast } from '../../state/ui'
import { EFFECTS_CHANGED, equipEffect, loadEffects, withWorn, type EffectCard, type EffectShelf } from './effectsData'
import { normRarity, rarityRank } from './rarity'
import { recommend } from '../../lib/recommend'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import { OwnBadge, SubBadge, useWorn, WearBtn } from './WearBtn'
import { showPlus } from '../../state/plusFlow'
import { usePlus } from '../../state/plus'
import { useShopSale } from '../../state/shopSale'
import { OffBadge } from './OffBadge'
import { hasMillidaAccount } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { openChest } from './chestOnly'
import { FxCanvas } from './fx/FxCanvas'
import { killFilmed } from './fx/KillFilm'
import { CapeFace } from './CapeFace'
import { FlatFigure } from '../character/FlatFigure'
import { usePlayerSkin } from './ShopStage'
import { loadMojangCapes } from '../../lib/capeText'
import '../../styles/pixel/rarity-ladder.css'
import type { ItemRef, Rarity, ShopDay, ShopSource } from '../../lib/rubies'
import { buyWay } from './buyWay'
import { useFilmStage } from '../chest/filmGate'
import { entriesOf, type Entry, type Owned } from './catalogEntries'
import { offerBases } from './showcase'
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
  const flat = !!e.fx || !!e.cape || !!e.none
  const item = useMemo(() => (flat ? undefined : ref(e.item!)), [e, flat])
  const btnRef = useMemo(() => (flat ? undefined : hoverTryProps(e.id).ref), [e.id, flat])
  return (
    <ShopItemCard
      item={item}
      art={e.none ? <span className="si-none"><PxIcon name={NONE[e.cat]!.icon} size={72} /></span> : e.cape ? <CapeFace url={e.cape.url} /> : e.fx ? <span className="sic-fxclip"><FxCanvas kind={e.fx.kind} style={e.fx.style} /></span> : undefined}
      name={e.name}
      rarity={e.rarity}
      noRarity={e.none}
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
          <WearBtn worn={worn} fixed={!!e.cape || !!e.none} size="sm" track="shop_tile_wear" onClick={() => hand.wear(e)} />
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
            {e.cut ? <s>{e.cut.was.toLocaleString(intlTag())}</s> : null}
          </CardBtn>
        )
      }
      extra={e.sub?.until ? <SubBadge tier={e.sub.tier} until={e.sub.until} /> : worn || (e.owned && !mine) ? <OwnBadge worn={worn} /> : e.cut ? <span className="ts-off"><OffBadge pct={e.cut.pct} /></span> : null}
    />
  )
})

/** «Без плаща» и прочие: первая плитка раздела снимает то, что надето на это место (владелец 26.12.2026). */
const NONE: Partial<Record<Cat, { icon: string; name: string }>> = {
  cape: { icon: 'cape', name: 'Без плаща' }, wings: { icon: 'wings', name: 'Без крыльев' }, hat: { icon: 'hat', name: 'Без шапки' },
  back: { icon: 'backpack', name: 'Без рюкзака' }, pet: { icon: 'paw', name: 'Без питомца' },
}
const noneOf = (cat: Cat): Entry => ({ id: 'none:' + cat, base: 'none:' + cat, cat, name: t(NONE[cat]!.name), rarity: 'COMMON', price: 0, owned: true, preview: null, released: '', got: 0, sales: 0, plus: false, newyear: false, none: true })

const SKELETONS = Array.from({ length: 10 }, (_, i) => <span key={'s' + i} className="skel si-skel" aria-hidden="true" />)

/** Раздел вещей: заголовок и своя сетка. В DOM только видимые ряды и запас, картинки и 3D лениво. */
function ItemGroup({ id, title, list, sel, isWorn, mine, tier, hand }: { id: Cat; title: string; list: Entry[]; sel: string; isWorn: (e: Entry) => boolean; mine: boolean; tier: string | null | undefined; hand: Hand }) {
  const t = useT()
  const v = useVirtualRows(list.length, { minCol: 170, gap: 12, overscan: 3, guess: 262, kin: 'items' })
  // The number counts from the start of the section. Counted from the first drawn row it changed for every card with each row
  // scrolled, and forty cards were built anew.
  return (
    <div id={catAnchor(id)} className="si-group">
      <div className="sh-head wd-catalog-head"><h2>{t(title)}</h2></div>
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

/** Надет ли именно этот цвет: у вещи с цветами сверяется полный код. */
const wornIs = (worn: ReadonlySet<string>, e: Entry) => worn.has(e.item?.baseId ? e.id : e.base)

/** «Мои вещи» открываются с полученного последним. */
const firstSort = (mine: boolean, bySales: boolean): ItemSort => (mine ? 'new' : bySales ? 'pop' : 'rec')

/** `bySales` — новый порядок магазина: внутри разделов по продажам. Контрольной группе опыта остаётся «Рекомендуем». */
export function ItemsCatalog({ acts, day, bySales = true }: { acts: TodayActs; day: ShopDay | null; bySales?: boolean }) {
  const t = useT()
  const [got, setGot] = useState<{ items: CosmeticItem[]; own: Owned } | null>(null)
  // Баланс меняет `day` при каждой покупке, а вещи дня те же: список из тысячи карточек заново не строим.
  const bases = [...offerBases(day)].join()
  const offers = useMemo(() => offerBases(day), [bases])
  const items = useMemo(() => got && entriesOf(got.items, got.own, offers), [got, offers])
  const sale = useShopSale()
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
  const [sort, setSort] = useState<ItemSort>(firstSort(mine, bySales))
  const [sel, setSel] = useState('')
  // Смена кнопки «Гардероба»: выбранная вещь прошлой ленты не тянется в панель (P2-1).
  useEffect(() => {
    setSel('')
    setSort(firstSort(mine, bySales))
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
          setGot({ items: cat0.items || [], own })
        })
        .catch(() => {
          if (!alive) return
          // Сеть моргнула: каталог не остаётся пустым навсегда (в ленте оставались одни эффекты) — три повтора, дальше «Не удалось загрузить».
          if (tries++ < 3) retry = setTimeout(() => void load(), 1500 * tries)
          else setGot((was) => was ?? { items: [], own: { items: [] } })
        })
    void load()
    void loadEffects().then((l) => alive && setShelves(l)).catch(() => {}).finally(() => alive && setFxIn(true))
    // Открывают сундук — список перечитаем, когда сцена уйдёт: пересчёт съедал её первые кадры.
    let late = false
    const scene = () => useFilmStage.getState().coming
    const again = () => void (scene() ? (late = true) : load())
    const offStage = useFilmStage.subscribe(() => {
      if (!late || scene()) return
      late = false
      void load()
    })
    const fxAgain = () => void loadEffects().then((l) => alive && setShelves(l)).catch(() => {})
    window.addEventListener('m-look-changed', again)
    window.addEventListener(EFFECTS_CHANGED, fxAgain)
    return () => {
      alive = false
      if (retry) clearTimeout(retry)
      offStage()
      window.removeEventListener('m-look-changed', again)
      window.removeEventListener(EFFECTS_CHANGED, fxAgain)
    }
  }, [acts.balance, sale])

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
        id: 'fx:' + c.code, base: c.code, cat: (s.kind === 'kill_effect' ? 'kill' : 'fx') as Cat, name: c.name, rarity: c.rarity, price: c.price || 0, ...(!c.owned && c.price && c.cut ? { cut: c.cut } : null), owned: c.owned || !c.price, preview: null, released: '', got: 0, sales: 0, plus: c.plus, newyear: false, fx: { kind: s.kind, style: c.style, note: c.note, ownedNote: c.ownedNote },
      })),
    )
    const cp: Entry[] = !mine || items === null ? [] : capes.map((c) => ({ id: 'cape:' + c.id, base: 'cape:' + c.id, cat: 'cape' as Cat, name: c.name, rarity: 'EPIC' as Rarity, price: 0, owned: true, preview: null, released: '', got: 0, sales: 0, plus: false, newyear: false, cape: { id: c.id, url: c.url } }))
    return [...(items ?? []), ...fx, ...cp]
  }, [items, shelves, capes, mine])
  const wornFx = useMemo(() => new Set(shelves.flatMap((s) => s.items.filter((i) => i.equipped).map((i) => 'fx:' + i.code))), [shelves])
  const isWorn = useCallback((e: Entry): boolean => (e.none ? !(e.cat === 'cape' && capeOn) && !all.some((x) => x.cat === e.cat && (x.cape ? false : wornIs(worn, x))) : e.cape ? !!capeOn && capeOn === e.cape.url : e.fx ? wornFx.has(e.id) : wornIs(worn, e)), [worn, wornFx, capeOn, all])

  // Магазин — только то, что продаётся; бесплатное (визуалы и т.п.) выдано всем и лежит в «Моих вещах» (владелец 18.12.2026).
  // Бесплатные визуальные эффекты в продаже не лежат: платными остаются только убийства и серии (владелец 18.12.2026).
  // «Мои вещи»: дубли убираются только по одному коду (seen по базе при загрузке); вещи с одним названием и разными кодами — разные покупки, различает плашка редкости.
  const inSeg = useMemo(() => all.filter((e) => (mine ? e.owned || !!e.sub?.ended : !e.also && (e.price > 0 || e.chest != null) && (!e.fx || /^FX_(KILL|STREAK)_/.test(e.base)))), [all, mine])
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
    const fresh = (a: Entry, b: Entry) => (mine ? b.got - a.got : 0) || b.released.localeCompare(a.released)
    const pop = (a: Entry, b: Entry) => b.sales - a.sales || fresh(a, b)
    const order = (f: Entry[]) => {
      if (sort === 'rec') return recommend(f, { sales: (e) => e.sales, released: (e) => e.released, rank: (e) => rarityRank(e.rarity), epicRank: rarityRank('EPIC') })
      return f.sort(
        sort === 'asc' ? (a, b) => cost(a) - cost(b) || pop(a, b) : sort === 'desc' ? (a, b) => cost(b) - cost(a) || pop(a, b) : sort === 'rar' ? (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || pop(a, b) : sort === 'pop' ? pop : (a, b) => fresh(a, b) || rarityRank(b.rarity) - rarityRank(a.rarity),
      )
    }
    // Эффекты убийства и серий — первыми в своём разделе: продаж по ним служба не считает, и за 35 частицами их не видно.
    // Сцены, снятые в игре («Дракон», «Нокаут»), — самыми первыми и от редких: их продаём, а стояли они после двадцати простых.
    const film = (e: Entry) => (e.fx?.kind === 'kill_effect' && killFilmed(e.fx.style) ? 1 + rarityRank(e.rarity) : 0)
    const lead = (f: Entry[]) => (sort === 'rec' || sort === 'pop' ? [...f.filter((e) => e.fx).sort((a, b) => film(b) - film(a)), ...f.filter((e) => !e.fx)] : f)
    return ITEM_CATEGORIES.map((c) => {
      const list = lead(order(inSeg.filter((e) => e.cat === c.id && (!needle || e.name.toLowerCase().includes(needle)))))
      return { ...c, list: mine && !needle && list.length && NONE[c.id] ? [noneOf(c.id), ...list] : list }
    })
  }, [inSeg, needle, sort, mine])
  // Пока вещи едут, разделы витрины уже стоят скелетонами: к ним можно прыгнуть.
  const shown = groups.filter((g) => g.list.length || (!mine && !needle && (items === null || ((g.id === 'fx' || g.id === 'kill') && !fxIn))))

  const picked = all.find((e) => e.id === sel) ?? null
  const showOn = useCallback((e: Entry | null, replay = false) => {
    if (e?.cape || e?.none) return
    if (!e) {
      hoverTry(null)
      hoverFx(null)
    } else if (e.fx) {
      hoverTry(null)
      hoverFx({ ...e.fx, rarity: e.rarity })
    } else {
      hoverFx(null)
      hoverTry(e.id, undefined, replay && e.item?.slot === 'EMOTE')
    }
  }, [])
  const choose = (e: Entry) => {
    setSel(e.id)
    showOn(e, true)
    // Нажатие ставит вещь в её слот примерочной под фигурой (крылья, за спиной, шапка, питомец, аура).
    const slot = e.fx && e.fx.kind !== 'aura' ? undefined : trySlot(e)
    if (slot && (e.item || e.fx?.kind === 'aura')) useShopLook.getState().put({ slot, item: e.item ? ref(e.item) : { code: e.id, name: e.name, slot: 'AURA', rarity: e.rarity, preview: null }, price: e.price, was: e.cut?.was, owned: e.owned, fx: e.fx })
  }

  // «Мои вещи»: клик по своей вещи надевает её (можно несколько, разные места на теле), повторный клик снимает.
  const toggleWear = (e: Entry) => {
    if (e.none) {
      const bases = all.filter((x) => x.cat === e.cat && !x.cape && !x.fx && wornIs(worn, x)).map((x) => x.base)
      const slot = TRY_SLOT[e.cat]
      if (bases.length) void takeOff(...bases).then((ok) => ok && slot && useShopLook.getState().drop(slot))
      if (e.cat === 'cape' && capeOn) {
        setCapeOn('')
        void import('../../lib/capeOff').then((m) => m.takeOffCape()).catch(() => {
          setCapeOn(capeOn)
          showToast(t('Не удалось снять'), 'error')
        })
      }
      return
    }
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
      if (slot && e.item && wornIs(worn, e) && !useShopLook.getState().tried[slot]) useShopLook.getState().put({ slot, item: ref(e.item), price: e.price, owned: true })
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
    else if (way === 'effect') acts.onBuyFx({ code: e.base, style: e.fx!.style, kind: e.fx!.kind, name: t(e.name), rarity: e.rarity, price: e.price, cut: e.cut, note: e.fx!.note })
    else if (way === 'item') acts.onBuy({ item: ref(e.item!), price: e.item!.priceRubies ?? 0, basePrice: e.cut?.was ?? e.item!.priceRubies ?? 0, discountPct: e.cut?.pct ?? 0, owned: false, leavesAt: '' }, 'wardrobe' as ShopSource)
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
      note: picked.owned ? (picked.fx?.ownedNote ?? picked.fx?.note) : picked.fx?.note,
      rarity: picked.rarity,
      price: picked.price,
      was: picked.owned ? undefined : picked.cut?.was,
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
    <section id={mine ? 'shop-items-mine' : 'shop-items'} className="sv-sec si-sec" data-section="items" data-off={mine ? undefined : ''}>
      <div className="wd-tools">
        <SortSelect sort={sort} onSort={setSort} />
        <WardrobeSearch value={q} onChange={setQ} label={t('Поиск')} track="wardrobe_search_clear" />
      </div>
      {shown.map((g) => (
        <ItemGroup key={g.id} id={g.id} title={'title' in g ? g.title : g.label} list={g.list} sel={sel} isWorn={isWorn} mine={mine} tier={tier} hand={hand} />
      ))}
      {mine && items === null ? <div className="si-grid">{SKELETONS}</div> : null}
      {items && !shown.length ? (
        <div className="si-empty">
          <OwnFlat />
          <b>{t('Ничего не нашли')}</b>
        </div>
      ) : null}
    </section>
  )
}

/** «Ничего не нашли»: стоит сам игрок. */
function OwnFlat() {
  const skin = usePlayerSkin()
  return skin ? <FlatFigure url={skin.url} slim={skin.slim} height={150} /> : null
}
