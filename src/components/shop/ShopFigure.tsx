import { heroEnd, heroOpened, heroStep } from '../../lib/heroTiming'
import { SkinCta } from '../lobby/SkinCta'
import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode, useLayoutEffect } from 'react'
import { onHead, TIER_ACCENT } from '../plus/tierItems'
import type { ItemRef, Rarity } from '../../lib/rubies'
import { onHoverFx, onHoverSkin, onHoverTry, type FxTry, type SkinTry } from '../../lib/shopTry'
import { catalogNow, loadCosmeticCatalog, type CosmeticItem } from '../../lib/gameProfile'
import { textureSource } from '../../lib/textureSource'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { intlTag, useT } from '../../i18n'
import { useShopPick } from '../../state/shopPick'
import { useShopSale } from '../../state/shopSale'
import { useShopSetBuy } from '../../state/shopSetBuy'
import { lookSlotOf, toBuy, useShopLook } from '../../state/shopLook'
import { normRarity, RARITY_TONE, rarityProps, rarityRank } from './rarity'
import { useShopTab } from '../../state/shopTab'
import { SceneBack, ShopStage, STAGE_FEET, StageGhost } from './ShopStage'
import { useWorn, WearBtn, WORN_UNKNOWN } from './WearBtn'
import { FxCanvas } from './fx/FxCanvas'
import { killFilmed } from './fx/KillFilm'
import type { EffectKind } from './effectsData'
import '../../styles/pixel/effects.css'

const TryTabs = lazy(() => import('./TryTabs'))

const refs = (items: readonly CosmeticItem[]) =>
  new Map<string, ItemRef>(items.map((i) => [i.id, { code: i.id, name: i.name, slot: i.slot, rarity: normRarity(i.rarity) ?? 'COMMON', preview: i.preview ?? null }]))

/** Спокойный цвет сцены, пока ничего не примерено: по разделу ленты, иначе по вкладке. */
const CALM: Record<string, string> = {
  'shop-plus': TIER_ACCENT.PLUS.a, 'shop-rubies': 'var(--m-danger)', 'shop-pass': 'var(--m-rarity-epic)', 'shop-calendar': 'var(--m-diamond)', 'shop-cases': 'var(--m-rarity-legendary)', 'shop-sets': 'var(--m-rarity-uncommon)',
  shop: 'var(--m-rarity-rare)', mine: 'var(--m-accent)', skins: 'var(--m-rarity-epic)',
}

/** Надетые коды → карточки каталога. Ответ о надетом бывает раньше каталога, и тогда расцветки в коде ещё нет: берём первую. */
export function wornRefs(worn: ReadonlySet<string>, known: ReadonlyMap<string, ItemRef>): ItemRef[] {
  const bases = new Set([...worn].map((c) => c.split('~')[0]!))
  return [...bases].flatMap((base) => {
    const code = [...worn].find((c) => c.startsWith(base + '~') && known.has(c)) ?? (known.has(base) ? base : [...known.keys()].find((c) => c.startsWith(base + '~')))
    return code ? [known.get(code)!] : []
  })
}

/** Дольше этого надетого не ждём: фигура встаёт как есть, а вещи — как придут (штаб 29.12.2026: «герой объёмный сразу»). */
const WORN_WAIT_MS = 400

/** Сцена фигуры: задник, лучи, круг под ногами и рамка — в цвете редкости вещи (владелец 23.12.2026). */
function FigScene({ rarity, tier, look, children }: { rarity?: Rarity; tier?: string; look: string; children: ReactNode }) {
  const calm = useShopTab((s) => CALM[s.at] ?? CALM[s.tab]!)
  return (
    <aside className={'v8-shop-fig' + (tier ? ' pv-stage' : rarity ? ' is-rar' : '')} aria-hidden="true" data-look={look} data-tone={rarity}
      style={{ ['--fig-tone' as string]: tier ?? (rarity ? RARITY_TONE[rarity] : calm), ...(tier ? { ['--sh-tone' as string]: tier } : null) }}>
      {children}
      <span className="mk-px-ring" aria-hidden="true" />
    </aside>
  )
}

/**
 * Фигура игрока справа от витрины. Наведение на вещь одевает её на фигуру,
 * наведение на эффект рисует его вокруг игрока, на скин — надевает скин; мышь ушла — фигура возвращается
 * к тому, что надето. Пока вещь грузится, на фигуре стоит силуэт-скелет, а не пустота.
 */
export function ShopFigure({ on }: { on: boolean }) {
  const [codes, setCodes] = useState<string[]>([])
  const [fx, setFx] = useState<FxTry>(null)
  const [skin, setSkin] = useState<SkinTry>(null)
  const [tone, setTone] = useState<string>()
  const [emoteReplay, setEmoteReplay] = useState(0)
  useEffect(() => onHoverTry((c, color, replay) => {
    if (replay) setEmoteReplay((n) => n + 1)
    setCodes(c === null ? [] : Array.isArray(c) ? c : [c])
    setTone(c && (color === TIER_ACCENT.PLUS.a || color === TIER_ACCENT.DIAMOND.a) ? color : undefined)
  }), [])
  useEffect(() => onHoverFx(setFx), [])
  // Скин встаёт на фигуру сразу (прежняя модель, новая текстура); картинка догружается в кеш параллельно (QA-4 п.3).
  useEffect(
    () =>
      onHoverSkin((next) => {
        setSkin(next)
        if (!next) return
        void textureSource(next.url)
          .then((src) => {
            const im = new Image()
            if (!/^(data|blob):/i.test(src)) im.crossOrigin = 'anonymous'
            im.src = src
          })
          .catch(() => {})
      }),
    [],
  )
  const [known, setKnown] = useState<Map<string, ItemRef>>(() => refs(catalogNow()?.items ?? []))
  const worn = useWorn()
  const shop = useShopTab((s) => s.tab === 'shop')
  const dressedUp = worn.size > 0
  useEffect(() => {
    if ((!codes.length && !dressedUp) || known.size) return
    let alive = true
    void loadCosmeticCatalog()
      .then((c) => {
        if (!alive) return
        if (c.items.length) setKnown(refs(c.items))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [codes, known.size, dressedUp])
  // Пока надетое едет, на пьедестале силуэт: голая фигура, которая тут же оденется, — это мигание.
  // Раньше обычных эффектов: сцена внизу докладывает о себе в них же, и её часы уже должны идти.
  useLayoutEffect(() => {
    if (!on) return
    heroOpened()
    return () => heroEnd('left')
  }, [on])
  const [begun, setBegun] = useState(false)
  const begin = begun || !shop || !!codes.length || (worn !== WORN_UNKNOWN && (!dressedUp || !!known.size))
  useEffect(() => {
    if (begun) return
    if (begin) heroStep('worn')
    if (begin) return setBegun(true)
    const timer = window.setTimeout(() => setBegun(true), WORN_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [begun, begin])
  // Примеренное по слотам стоит на фигуре и без мыши; наведённая вещь заменяет примеренную в том же слоте.
  const tried = useShopLook((s) => s.tried)
  const hovered: ItemRef[] = codes.map((code) => known.get(code) ?? { code, name: '', slot: '', rarity: 'COMMON', preview: null })
  const items: ItemRef[] = useMemo(() => {
    // A subscription preview replaces the outfit temporarily. Do not mix in a
    // previously tried hat or pet while its catalog metadata is still loading.
    if (tone) return hovered
    const slots = new Set(hovered.map((i) => lookSlotOf(i.slot, i.name)).filter(Boolean))
    const head = hovered.some(onHead)
    const keep = Object.values(tried).filter((x) => x && !x.fx && !(head && onHead(x.item)) && !hovered.some((h) => h.code === x.item.code) && !slots.has(lookSlotOf(x.item.slot, x.item.name)))
    const shown = [...hovered, ...keep.map((x) => x!.item)]
    // Набор показываем чистым; в «Моих вещах» своё надетое ставит примерочная, там его и снимают.
    if (!shop || codes.length > 1) return shown
    // Остальные места — то, что на игроке сейчас: облик виден целиком, а не вещь на голом скине.
    const own = wornRefs(worn, known).filter((i) => i.slot !== 'EMOTE')
    return [...shown, ...own.filter((i) => !shown.some((s) => s.code === i.code || lookSlotOf(s.slot, s.name) === lookSlotOf(i.slot, i.name) || (onHead(s) && onHead(i))))]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codes, known, tried, tone, worn, shop])
  const shownFx: FxTry = fx ?? (tried.aura?.fx ? { kind: tried.aura.fx.kind, style: tried.aura.fx.style } : null)
  const wornNow = useMemo(() => wornRefs(worn, known).filter((i) => i.slot !== 'EMOTE'), [worn, known])
  const looks = useShopTab((s) => s.tab !== 'skins')
  // Цвет сцены: эффект или вещь под рукой (у набора — самая редкая), иначе последняя примеренная.
  const near = fx?.rarity ?? codes.map((c) => known.get(c)?.rarity).reduce<Rarity | undefined>((a, b) => (rarityRank(b) > rarityRank(a) ? b : a), undefined)
  const rarity = near ?? Object.values(tried).slice(-1)[0]?.item.rarity
  const t = useT()
  const pick = useShopPick((s) => s.pick)
  const sale = useShopSale()
  const setBuy = useShopSetBuy((s) => s.node)
  return (
    <div className="v8-shop-figcol">
    <FigScene rarity={rarity} tier={tone} look={codes.join(',')}>
      {begin ? <ShopStage on={on} emoteReplay={emoteReplay} items={items} skin={skin} lead={codes.length === 1 ? codes[0] : ''} loader timed /> : <div className="sv-stage is-loading"><SceneBack feet={STAGE_FEET} /><StageGhost skin={skin} /></div>}
      {shownFx && !tone ? (
        <div className="fx-stage fg-fx" data-fxkind={shownFx.kind} data-film={(shownFx.kind === 'kill_effect' && killFilmed(shownFx.style)) || undefined}>
          <FxCanvas kind={shownFx.kind as EffectKind} style={shownFx.style} big bare={shownFx.kind === 'kill_effect'} />
        </div>
      ) : null}
    </FigScene>
    <div className="fg-under">
    {looks && !setBuy ? (
      <Suspense fallback={null}>
        <TryTabs own={wornNow} />
        <SkinCta at="shop" />
      </Suspense>
    ) : null}
    {setBuy}
    {pick && !setBuy ? (
      <div className="si-pickbar" {...rarityProps(pick.rarity)}>
        <b className="si-pickname">
          {pick.name}
          <i className="si-dot" aria-hidden="true" />
        </b>
        {pick.note ? <span className="si-since">{t(pick.note)}</span> : null}
        {pick.onChest ? (
          <button className="btn md danger si-act si-chest" disabled={pick.busy} data-track="shop_items_chest" onClick={pick.onChest}>
            <PxIcon name="chest" size={18} />
            {t('Открыть сундук')}
          </button>
        ) : null}
        {pick.onBuy && !toBuy(tried).length ? (
          <button className="btn md danger si-act" disabled={pick.busy} data-track="shop_items_buy" onClick={pick.onBuy}>
            {t('Купить')} · <Ruby size={16} /> {((!sale && pick.was) || pick.price).toLocaleString(intlTag())}
            {sale && pick.was ? <s>{pick.was.toLocaleString(intlTag())}</s> : null}
          </button>
        ) : null}
        {pick.onWear ? (
          <WearBtn worn={!!pick.worn} className="si-act" busy={pick.busy} track="shop_items_wear" onClick={pick.onWear} />
        ) : null}
      </div>
    ) : null}
    </div>
    </div>
  )
}
