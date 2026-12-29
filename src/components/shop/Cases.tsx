import { Fragment, lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Ruby } from '../Ruby'
import { Icon } from '../Icon'
import { ChestLive } from '../daily/ChestLive'
import { themeOf, type Theme as ChestTheme } from '../daily/chestThemes'
import type { ChestTier } from '../../lib/rubies'
import { newRequestId, openCase, opensOf, type CaseContents, type CaseOpened, type CaseDrop, type CaseView, type ItemRef } from '../../lib/rubies'
import { Shard, toneStyle } from './parts'
import { Head } from '../Head'
import { DayClock, OffBadge } from './SetsV2'
import { ItemCardArt } from './ItemCardArt'
import { ChestWindow } from './ChestWindow'
import { AuthorCodeField } from './AuthorCodeField'
import { beforePayment } from '../../lib/payGate'
import { caseContents, contentsNow } from './caseContents'
import type { Coin } from './CaseShowcase'
import { rarityRank } from './rarity'
import { ChestPop } from '../chest/ChestPop'
import type { RevealData } from '../chest/revealData'
import { caseOpenKeys } from '../chest/answerDeadline'
import { forgetOpening, noteOpening, offerUnseen } from '../chest/unseenOpen'
import { caseCoins, prizeRanges } from './casePrizes'
import { whenIdle } from '../../lib/idle'
import { useOffscreenPause } from './useOffscreen'
import { intlTag, t, useT } from '../../i18n'
import { Section as V8Section } from '../v8/Section'
import '../../styles/pixel/ruby-packs.css'
import { takeChestAsk, useChestAsk } from './chestOnly'
import '../../styles/pixel/case-card.css'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { Rarity, ShopPack } from '../../lib/rubies'
import { PlayChestCard } from './PlayChestCard'
import { ShelfItems } from './ShelfItems'
import { usePlayChests } from '../../state/playChests'
import { caseShelf, rarestItems } from './wardrobeLayout'
import { OwnChestCards, useOwnChests, type OwnGroup } from './OwnChestCards'
import { NightCard, useNightCard } from './NightCard'
import { caseCut, caseTheme, caseTopRarity } from './caseTheme'
import { GapLabel } from './BuySheet'
import { useGapSum } from './useGap'
import { demoCase, demoDelay, demoOpens, demoRun } from './caseDemo'
import { filmOf, useFilmStage } from '../chest/filmGate'

/** Окно открытия и витрина состава грузятся лениво вместе со своими стилями. */
const filmCode = () => import('../chest/ChestFilm')
const ChestFilm = lazy(filmCode)
const warmFilm = (id: string, head = false) => void (filmOf(id) && (filmed = true) && filmCode().then((m) => m.warmFilm(id, head)).catch(() => {}))
/** Плеер мог и не грузиться: тогда забывать нечего. */
let filmed = false
const coolFilms = () => void (filmed && filmCode().then((m) => m.coolFilms()).catch(() => {}))
/** Мышь проехала по витрине мимо — ролик не нужен: он едет, когда рука на плитке задержалась. */
const HAND_MS = 180
let hand: ReturnType<typeof setTimeout> | undefined
const onTile = (id: string) => ({
  onPointerEnter: () => {
    clearTimeout(hand)
    hand = setTimeout(() => warmFilm(id, true), HAND_MS)
  },
  onPointerLeave: () => clearTimeout(hand),
})
const RelicBanner = lazy(() => import('./RelicBanner'))
/** An opening is on its way but shows nothing: the window does not stand forever. */
const LEAVE_MS = 8000
/** So long an opening takes to announce itself. */
const ASIDE_MS = 250

/**
 * Ящики (02.10.2026; в коде case*, в интерфейсе «Ящик» — слово владельца): тема из нескольких наборов, выпадает случайная вещь темы,
 * которой у игрока ещё нет. Раз в `pity` открытий — эпическая или выше. Проценты
 * игроку не показываются: только редкость, что выпадает чаще всего. Открытие — сундук трясётся, лента вещей едет и встаёт на
 * вещи из ответа службы. Анимация — только transform и opacity.
 */

/**
 * Сундук ящика. Свой материал и свой способ открыться даёт тема (daily/chestThemes); здесь — запасной вид
 * для кода, которого лаунчер ещё не знает: модель уровня, перекрашенная в цвет ящика (bbModel.tintPixels).
 */
const CHEST: Record<string, { tier: ChestTier; tint?: string }> = {
  // Осколочные — обсидиан с бирюзой, как в игре: иней, синий и обсидиан на витрине не спутать.
  shards: { tier: 'EPIC', tint: '#3de0c8' },
  shards_small: { tier: 'EPIC', tint: '#3de0c8' },
  flame: { tier: 'RARE', tint: '#ff6a1a' },
  dark: { tier: 'EPIC', tint: '#8b46ff' },
  future: { tier: 'RARE' },
  cozy: { tier: 'COMMON' },
  wings: { tier: 'COMMON', tint: '#3d6aff' },
  pets: { tier: 'RARE', tint: '#ffc93d' },
  emotes: { tier: 'EPIC', tint: '#ff5fa8' },
  mythic: { tier: 'RARE', tint: '#ff2d55' },
  capes: { tier: 'RARE' },
  hats: { tier: 'COMMON' },
  effects: { tier: 'EPIC', tint: '#ff5fa8' },
  starter: { tier: 'COMMON' },
  // Новогодний (ТЗ нового года, 7.1): инеевый сундук.
  newyear: { tier: 'COMMON', tint: '#e9eeff' },
}
/** Витрина слева направо: ящик сезона, дальше по открытиям за рубины за 14 дней (26.12.2026); на сайте порядок тот же. Коды — как у службы, здесь все, что она продаёт. */
const SHOWCASE = ['newyear', 'emotes', 'wings', 'starter', 'pets', 'mythic', 'capes', 'effects', 'hats', 'shards', 'shards_small']
/** Свой сундук есть у каждого известного ящика; уровень и оттенок — запасной вид. */
export const chestLookOf = (id: string): { tier: ChestTier; tint?: string; theme?: ChestTheme } => ({ ...(CHEST[id] ?? { tier: 'COMMON' as const }), theme: themeOf(id) })

/** Служба присылает и «Мифический», и «Ящик крыльев»: слово «ящик» не повторяем. */
export const caseTitle = (c: CaseView) => (/ящик/i.test(c.title) ? c.title : t('Ящик «{title}»', { title: c.title }))
/** Цвет ящика для подложки и тона: RRGGBB от службы → #rrggbb. */
export const caseHex = (c: CaseView) => '#' + (c.color || '8B8B8B').replace('#', '')
const tint = (c: CaseView): CSSProperties => ({ ['--sh-tone' as string]: caseHex(c), ['--cs' as string]: caseHex(c) })


/**
 * Разнообразие вместо расцветок: одна вещь — один раз (по базовому коду,
 * «КОД~расцветка» → «КОД»), и соседние — из разных мест на теле, по кругу.
 * Иначе лента показывала одни крылья в трёх цветах.
 */
export function variety(items: ItemRef[]): ItemRef[] {
  const seen = new Set<string>()
  const bySlot = new Map<string, ItemRef[]>()
  for (const it of items) {
    const base = it.code.split('~')[0]!
    if (seen.has(base)) continue
    seen.add(base)
    const list = bySlot.get(it.slot) ?? []
    list.push(it)
    bySlot.set(it.slot, list)
  }
  const lanes = [...bySlot.values()]
  const out: ItemRef[] = []
  for (let i = 0; out.length < seen.size; i++) for (const lane of lanes) if (lane[i]) out.push(lane[i]!)
  return out
}

/** Пул вещей ящика для «что выпадает»: сначала обложка, потом весь состав. */
function usePool(view: CaseView): ItemRef[] {
  const [pool, setPool] = useState<ItemRef[]>(() => variety(view.cover))
  useEffect(() => {
    let alive = true
    caseContents(view.id)
      .then((c) => alive && c.items.length && setPool(variety([...view.cover, ...c.items.map((x) => x.item)])))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [view.id])
  return pool
}

/**
 * Сундук ящика своего цвета: на карточке, в герое и в окне покупки. `pop` —
 * из него по очереди выскакивают вещи пула (ChestPop), `delay` разводит
 * карточки во времени.
 */
export function CaseArt({ view, size = 150, pop, delay = 0 }: { view: CaseView; size?: number; pop?: boolean; delay?: number }) {
  const c = chestLookOf(view.id)
  const pool = usePool(view)
  const chest = <ChestLive ready tier={c.tier} tint={c.tint} theme={c.theme} size={view.id === 'shards_small' ? Math.round(size * 0.75) : size} look="model" />
  return (
    <span className="cs3-art" style={tint(view)}>
      {pop ? (
        <ChestPop items={pool} coins={caseCoins(view)} delay={delay}>
          {chest}
        </ChestPop>
      ) : (
        chest
      )}
    </span>
  )
}

/** Как открыть: за цену или бесплатный первый. */
export type CaseMode = 'one' | 'free' | 'pack'
/** Не хватает рубинов: спросить в окне, сразу платить показанную сумму или выбрать пакет. */
export type CaseHow = 'ask' | 'pay' | 'packs'
/** Ящик в окне открытия: сам ящик и как его открыли. */
export type CaseRun = CaseView & { mode?: CaseMode; /** Сундук уже куплен докупкой рубинов: первое открытие идёт с номером этой оплаты, служба отдаёт тот же приз. */ paidAs?: string }
/** Цена открытия этим способом. */
export const casePriceOf = (c: CaseView, mode: CaseMode = 'one') => (mode === 'free' ? 0 : mode === 'pack' ? packOf(c)!.price : c.price)
/** Сколько сундуков в пачке и её цена — от службы. Служба продаёт только по десять; нет пачки — null. */
export const packOf = (c: CaseView): { count: 10; price: number } | null =>
  c.multi?.count === 10 && c.multi.price > 0 ? { count: 10, price: c.multi.price } : null
/** Сколько сундуков откроется этим способом. */
export const caseCountOf = (mode: CaseMode = 'one'): 1 | 10 => (mode === 'pack' ? 10 : 1)

/** Зачёркнутая цена: прежняя на распродаже, у подписчика — цена без его скидки. 0 — зачёркивать нечего. */
const wasOf = (c: CaseView, sub?: boolean): number => caseCut(c)?.was ?? (sub && c.basePrice > c.price ? c.basePrice : 0)

/** Осколков не хватает: рубинами их не купить, поэтому вместо цены — сколько есть, а кнопка ведёт к заданиям. */
const shardsShort = (c: CaseView, balance: number) => c.currency === 'shards' && c.price > balance
function ShardsHave({ view, balance, size }: { view: CaseView; balance: number; size: number }) {
  const t = useT()
  return (
    <>
      <Shard size={size} />
      {t('{n} из {m}', { n: balance.toLocaleString(intlTag()), m: view.price.toLocaleString(intlTag()) })}
    </>
  )
}

/** Все вещи ящика уже есть: куда идти дальше. */
interface NextCase {
  title: string
  open: () => void
}

/** Карточка ящика: большой сундук своего цвета, имя, кнопка цены; шансы — (i) в углу. */
/** Кнопка цены ящика; подписчику — зачёркнутая цена без скидки рядом. */
function CasePrice({ view, balance, busy, sub, size = 'md', onOpen }: { view: CaseView; balance: number; busy: boolean; sub?: boolean; size?: 'md' | 'lg'; onOpen: () => void }) {
  const t = useT()
  if (shardsShort(view, balance))
    return (
      <button className={'btn ' + size + ' secondary sv-pbtn'} disabled={busy} data-track="case_tasks" onClick={onOpen}>
        {t('Задания')}
        <ShardsHave view={view} balance={balance} size={size === 'lg' ? 22 : 16} />
      </button>
    )
  // Не хватает рубинов: кнопка говорит сколько и ведёт на пополнение, а не стоит серой с ценой (24.12.2026).
  if (view.currency !== 'shards' && view.price > balance)
    return (
      <button className={'btn ' + size + ' primary sv-pbtn'} disabled={busy} data-track="case_topup" onClick={onOpen}>
        <span className="cs3-open">{t('Не хватает')}</span>
        <Ruby size={size === 'lg' ? 22 : 16} />
        {(view.price - balance).toLocaleString(intlTag())}
      </button>
    )
  return (
    <button className={'btn ' + size + ' ' + (view.price > balance ? 'secondary' : 'primary') + ' sv-pbtn'} disabled={busy} data-track="case_open" onClick={onOpen}>
      <span className="cs3-open">{t('Открыть за')}</span>
      {view.currency === 'shards' ? <Shard size={size === 'lg' ? 22 : 16} /> : <Ruby size={size === 'lg' ? 22 : 16} />}
      {view.price.toLocaleString(intlTag())}
      {wasOf(view, sub) ? <s className="sv-was">{wasOf(view, sub).toLocaleString(intlTag())}</s> : null}
    </button>
  )
}

/** Ящик дня в первом экране: большой сундук на своей сцене, −30%, часы, цена. */
export function HeroCase({ view, balance, busy, sub, refreshAt, ofDayPct, onOpen }: { view: CaseView; balance: number; busy: boolean; sub?: boolean; refreshAt?: string; ofDayPct: number; onOpen: () => void }) {
  const t = useT()
  return (
    <div className="card cs3-hero" style={tint(view)} data-kind="case_day" data-id={view.id} {...onTile(view.id)}>
      <button className="cs3-hero-stage" aria-label={caseTitle(view)} data-track="case_hero" disabled={busy} onClick={onOpen}>
        <span className="sv-scene cs3-scene" aria-hidden="true">
          <i className="sv-rays" />
          <i className="sv-glow" />
        </span>
        <CaseArt view={view} size={230} pop />
      </button>
      <span className="sv-corner">
        <span className="sv-daytag">{t('Ящик дня')}</span>
        <OffBadge pct={ofDayPct} />
        {refreshAt ? <DayClock to={refreshAt} /> : null}
      </span>
      <div className="sv-stand-foot">
        <b className="sv-stand-name">{view.title}</b>
        <CasePrice view={view} balance={balance} busy={busy} sub={sub} size="lg" onOpen={onOpen} />
      </div>
    </div>
  )
}

/** Подложка здесь — светлый tone, поэтому буквы тёмные у всех: белая «РЕЛИКВИЯ» на золоте не читалась. */
const rarityVars = (r: Rarity): CSSProperties => ({ ['--rt' as string]: RARITY_PALETTE[r].tone, ['--ri' as string]: RARITY_PALETTE.COMMON.ink })

/** Сцена ящика на карточке: пиксельное свечение цвета редкости, над сундуком сменяют друг друга вещи из него. */
export function CaseStageArt({ view, size = 160 }: { view: CaseView; size?: number }) {
  const r = caseTopRarity(view)
  // Состав ящика: настоящие вещи, которые могут выпасть (по одной на базовый код); пока не пришёл — cover.
  const [all, setAll] = useState<ItemRef[]>([])
  useEffect(() => {
    let live = true
    caseContents(view.id)
      .then((d) => live && setAll(rarestItems(d.items.map((w) => w.item), 12)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [view.id])
  const list = all.length ? all : view.cover ?? []
  return (
    <span className="rcs" style={{ ...rarityVars(r), ['--ct' as string]: caseTheme(view) } as CSSProperties}>
      <span className="rcs-glow" aria-hidden="true">
        {[0, 1, 2, 3].map((k) => (
          <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />
        ))}
      </span>
      <ShelfItems list={list} />
      <span className="rcs-chest">
        <CaseArt view={view} size={size} />
      </span>
    </span>
  )
}

function CaseCard({
  view,
  balance,
  busy,
  sub,
  free,
  ofDayPct,
  onOdds,
  onOpen,
  own,
  next,
}: {
  view: CaseView
  at?: number
  balance: number
  busy: boolean
  sub?: boolean
  /** На этой карточке — бесплатный первый ящик. */
  free?: boolean
  refreshAt?: string
  ofDayPct: number
  onOdds: () => void
  onOpen: (mode?: CaseMode) => void
  /** Свои неоткрытые сундуки этого вида: ×N на карточке и «Открыть (осталось N)». */
  own?: { count: number; busy: boolean; open: () => void }
  /** Все вещи ящика собраны: ящик, где вещи ещё есть. */
  next?: NextCase
}) {
  const t = useT()
  const short = shardsShort(view, balance)
  const cut = caseCut(view)
  return (
    <div
      className={'rp rp-case' + (free ? ' is-best' : '')}
      style={{ ...tint(view), ['--ct' as string]: caseTheme(view) } as CSSProperties}
      data-kind="case"
      data-id={view.id}
      data-ofday={view.ofDay ? '' : undefined}
      {...onTile(view.id)}
      onClick={(e) => {
        // Клик по карточке открывает окно ящика; кнопки цены (открыть, ×10) живут своей логикой.
        if (!(e.target as HTMLElement).closest('button')) onOdds()
      }}
    >
      <span className="mk-px-ring" />
      <div className="rcs-top">
        {own ? <span className="rcs-badge is-own">×{own.count}</span> : null}
        {free ? null : view.ofDay ? <OffBadge pct={ofDayPct} /> : cut && !own ? <OffBadge pct={cut.pct} /> : null}
        {free || (view.endsAt && !view.ofDay) ? (
          <span className={'rp-ribbon' + (free ? ' is-best' : '')}>{free ? t('Подарок') : <DayClock to={view.endsAt!} />}</span>
        ) : null}
      </div>
      <button className="rp-art" aria-label={caseTitle(view)} data-notip data-track="case_contents" onClick={onOdds}>
        <CaseStageArt view={view} />
      </button>
      <b className="rp-name">{view.title}</b>
      {free ? (
        <button className="rp-buy" disabled={busy} data-track="case_free" onClick={() => onOpen('free')}>
          <span className="rb-l">{t('Открыть')}</span>
        </button>
      ) : (
        <>
          {own ? (
            <button className="rp-buy" disabled={own.busy} data-track="own_chest_open" onClick={onOdds}>
              <span className="rb-l">{t('Открыть')}</span>
              <span className="rb-s">{t('осталось {n}', { n: own.count })}</span>
            </button>
          ) : next ? (
            <button className="rp-buy is-calm" data-track="case_next" onClick={next.open}>
              <span className="rb-l">{t('Собрано')}</span>
              <span className="rb-s">
                {next.title}
                <Icon id="i-arrow-r" />
              </span>
            </button>
          ) : short ? (
            <button className="rp-buy is-calm" disabled={busy} data-track="case_tasks" onClick={() => onOpen('one')}>
              <span className="rb-l">{t('Задания')}</span>
              <span className="rb-s">
                <ShardsHave view={view} balance={balance} size={16} />
              </span>
            </button>
          ) : (
            // Сначала — что может выпасть, рубины спишет кнопка в самом окне (владелец 23.12.2026).
            <button className="rp-buy" disabled={busy} data-track="case_open_look" onClick={onOdds}>
              <span className="rb-l">{t('Открыть')}</span>
              <span className="rb-s">
                {view.currency === 'shards' ? <Shard size={16} /> : <Ruby size={16} />}
                {view.price.toLocaleString(intlTag())}
                {wasOf(view, sub) ? <s>{wasOf(view, sub).toLocaleString(intlTag())}</s> : null}
              </span>
            </button>
          )}
          <span className="rcs-sub">
            {own && !next ? (
              <button className="rcs-link" disabled={busy} data-track="case_open" onClick={() => onOpen('one')}>
                {t('Купить за {n}', { n: view.price.toLocaleString(intlTag()) })}
              </button>
            ) : null}
          </span>
        </>
      )}
    </div>
  )
}

/**
 * Лента последних выпадений: стоит неподвижно, первая карточка — по левому краю сетки.
 * Новое выпадение въезжает слева на место первой и сдвигает остальные вправо (transform, 240 мс);
 * лишние уходят за правый край (overflow: hidden). При reduced-motion — без анимации.
 */
export function DropsTicker({ drops }: { drops: CaseDrop[] }) {
  const t = useT()
  const first = useRef<string | null>(null)
  const [relic, setRelic] = useState<CaseDrop | null>(null)
  const keyOf = (d: CaseDrop) => d.nick + '|' + d.item.code + '|' + d.at
  const head = drops[0] ? keyOf(drops[0]) : null
  useEffect(() => {
    if (first.current !== null && head !== null && head !== first.current && drops[0]?.item.rarity === 'RELIC') setRelic(drops[0])
    first.current = head
  }, [head])
  // Только DEV: ?casedemo=relic показывает баннер Реликвии сразу.
  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(location.search).get('casedemo') === 'relic' && drops[0]) setRelic({ ...drops[0], nick: 'Player1', item: { ...drops[0].item, rarity: 'RELIC' } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (!drops.length) return null
  const row = (k: string) =>
    drops.map((d) => (
      <span key={k + keyOf(d)} className={'cs2-drop' + (rarityRank(d.item.rarity) >= rarityRank('EPIC') ? ' is-hot' : '')} style={{ ...toneStyle(d.item), ['--rt' as string]: RARITY_PALETTE[d.item.rarity].tone } as CSSProperties}>
        <Head nick={d.nick} size={36} className="cs3-drop-head" />
        <span className="cs2-drop-art">
          <ItemCardArt item={d.item} />
        </span>
        <span className="cs2-drop-tx">
          <b>{d.nick}</b>
          <i>{d.item.name}</i>
        </span>
        {rarityRank(d.item.rarity) >= rarityRank('EPIC') ? <i className="mk-px-ring" aria-hidden="true" /> : null}
      </span>
    ))
  return (
    <div className="cs2-ticker" aria-label={t('Недавние выпадения')}>
      <div className="cs2-ticker-track" style={{ ['--n' as string]: drops.length }}>
        {row('a')}
        <span aria-hidden="true" className="cs2-ticker-dup">
          {row('b')}
        </span>
      </div>
      {relic ? (
        <Suspense fallback={null}>
          <RelicBanner drop={relic} onEnd={() => setRelic(null)} />
        </Suspense>
      ) : null}
    </div>
  )
}

/** Раздел «Ящики»: восемь карточек и лента выпадений под сеткой. */
export function CasesSection({
  cases,
  drops,
  refreshAt,
  ofDayPct,
  balance,
  shards = Infinity,
  busy,
  sub,
  packs,
  onOpen,
}: {
  cases: CaseView[] | null
  drops: CaseDrop[]
  refreshAt?: string
  ofDayPct: number
  balance: number
  /** Осколки: баланс для ящиков за осколки. Счёт ещё не пришёл — кнопка показывает обычную цену. */
  shards?: number
  busy: boolean
  sub?: boolean
  packs: readonly ShopPack[]
  onOpen: (c: CaseView, mode?: CaseMode, how?: CaseHow) => void
}) {
  const t = useT()
  const [look, setLook] = useState<CaseView | null>(null)
  // «Open» pressed: the chest trembles in its window until the film has its first picture. Nothing opens (sign-in, a payment) — the window goes.
  const [leaving, setLeaving] = useState(false)
  const coming = useFilmStage((s) => s.coming)
  const onStage = useFilmStage((s) => s.shown)
  // ×N на карточке ящика — только у купленного и не открытого ящика с тем же id; сундуки пропуска, наград и за игру — отдельные карточки.
  const { groups: ownGroups, busy: ownBusy, open: ownOpenReal, demo: ownDemo } = useOwnChests()
  useEffect(() => {
    if (!leaving) return
    const id = window.setTimeout(() => (setLook(null), setLeaving(false)), onStage ? 0 : coming || busy || ownBusy ? LEAVE_MS : ASIDE_MS)
    return () => window.clearTimeout(id)
  }, [leaving, coming, busy, ownBusy, onStage])
  // Окно сундука открыто — код сцены уже едет: после «Открыть» её не ждём.
  useEffect(() => {
    if (look) void filmCode().catch(() => {})
  }, [look])
  // Ушёл из магазина — ролики, которые ехали впрок, не нужны.
  useEffect(() => () => (clearTimeout(hand), coolFilms()), [])
  useEffect(() => void offerUnseen(), [])
  // «Открыть сундук» у вещи только из ящиков (shop/chestOnly): окно её ящика, как по нажатию на карточку.
  const asked = useChestAsk((s) => s.code)
  useEffect(() => {
    if (asked === null || !cases) return
    const code = takeChestAsk()
    const c = code ? cases.find((x) => x.id === code) : undefined
    if (c) setLook(c)
  }, [asked, cases])
  // Только DEV: ?casedemo=1 открывает окно открытия сразу, с выдуманными наградами (без входа и оплаты).
  const [demo, setDemo] = useState(() => import.meta.env.DEV && demoRun())
  const paused = useOffscreenPause<HTMLElement>()
  const shown = cases ? SHOWCASE.flatMap((id) => cases.filter((c) => c.id === id)) : cases
  // Раздел показался — ролики его сундуков едут заранее, в простое.
  const ids = shown?.map((c) => c.id).join(',') ?? ''
  useEffect(() => {
    const el = paused.current
    if (!ids || !el) return
    let cancel = () => {}
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return
      io.disconnect()
      cancel = whenIdle(() => void ((filmed = true), filmCode().then((m) => m.warmShelf(ids.split(','))).catch(() => {})))
    })
    io.observe(el)
    return () => (io.disconnect(), cancel())
  }, [ids, paused])
  // За игру — отдельная карточка только после получения статуса от службы.
  const hasPlayChest = usePlayChests((s) => !!s.view)
  // DEV `?casedemo=own`: свои сундуки открывают демо-сцену (в бою — openChestFlow, при сбое виден тост).
  const [demoOwn, setDemoOwn] = useState<OwnGroup | null>(null)
  const ownOpen = (g: OwnGroup, look?: boolean) => {
    ownOpenReal(g, look)
    if (ownDemo) {
      setDemoOwn(g)
      setDemo(true)
    }
  }
  const ownOn = new Map<string, OwnGroup>()
  for (const g of ownGroups) {
    const c = g.caseId ? (shown ?? []).find((x) => x.id === g.caseId) : undefined
    if (c) ownOn.set(c.id, g)
  }
  // Сундук новогодней ночи стоит первым своей карточкой (NightCard), а не в стопке уровня.
  const standalone = ownGroups.filter((g) => !g.night && ![...ownOn.values()].includes(g))
  const night = useNightCard()
  const ordered = caseShelf(shown ?? [], new Set(ownOn.keys()))
  // Собранный ящик ведёт к первому на витрине, где вещи ещё есть.
  const nextOf = (c: CaseView): NextCase | undefined => {
    const to = c.left === 0 ? ordered.find((x) => x.left > 0) : undefined
    return to && { title: caseTitle(to), open: () => setLook(to) }
  }
  // Сначала то, что продаётся, в конце первого ряда из четырёх — свой сундук и сундук за игру. Карточки большие, ничего не
  // свёрнуто (владелец 26.12.2026).
  const front = Math.max(1, 4 - Math.min(1, standalone.length) - Number(hasPlayChest) - Number(night))
  const gifts = (
    <Fragment key="gifts">
      <OwnChestCards groups={standalone} busy={ownBusy} open={ownOpen} />
      <PlayChestCard />
    </Fragment>
  )
  // Платный ящик не бывает «бесплатно» (владелец 18.12): бесплатный — только сундук за игру, отдельной карточкой.
  const freeId: string | undefined = undefined
  return (
    <section id="shop-cases" className="sv-sec" data-section="cases" ref={paused}>
      <V8Section title={t('Сундуки')} track="cases_all">
      {!cases ? (
        <div className="cs2-grid" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="skel cs2-skel" />
          ))}
        </div>
      ) : (
        <>
          <div className="cs2-grid">
            {night ? <NightCard busy={ownBusy} /> : null}
            {ordered.map((c, i) => [i === front ? gifts : null, (
              <CaseCard
                key={c.id}
                at={i}
                view={c}
                balance={c.currency === 'shards' ? shards : balance}
                busy={busy}
                sub={sub}
                free={c.id === freeId}
                refreshAt={refreshAt}
                ofDayPct={ofDayPct}
                onOdds={() => setLook(c)}
                onOpen={(mode) => onOpen(c, mode)}
                next={nextOf(c)}
                own={ownOn.has(c.id) ? { count: ownOn.get(c.id)!.chests.length, busy: ownBusy, open: () => ownOpen(ownOn.get(c.id)!) } : undefined}
              />
            )])}
            {ordered.length <= front ? gifts : null}
          </div>
          <DropsTicker drops={drops} />
        </>
      )}
      </V8Section>
      {look ? (
        <ContentsModal
          key={look.id}
          view={look}
          balance={look.currency === 'shards' ? shards : balance}
          busy={busy}
          sub={sub}
          packs={packs}
          onClose={() => setLook(null)}
          shaking={leaving}
          onOpen={(mode, how) => {
            onOpen(look, mode, how)
            setLeaving(true)
          }}
          next={nextOf(look)}
          own={ownOn.get(look.id) ? { count: ownOn.get(look.id)!.chests.length, busy: ownBusy, open: () => { ownOpen(ownOn.get(look.id)!, false); setLeaving(true) } } : undefined}
        />
      ) : null}
      {import.meta.env.DEV && demo ? (
        <CaseOpening view={demoCase} demo balance={9999} own={demoOwn ? { left: ownGroups.find((x) => (x.caseId ?? x.tier) === (demoOwn.caseId ?? demoOwn.tier))?.chests.length ?? 0, next: () => ownOpenReal(demoOwn) } : undefined} onBalance={() => {}} onFail={() => setDemo(false)} onDone={() => {}} onClose={() => { setDemo(false); setDemoOwn(null) }} onWear={() => {}} />
      ) : null}
    </section>
  )
}

/** «Мифический» → «Мифический сундук»: прилагательное без слова «сундук» в шапке окна повисало. Остальные названия — как есть. */
const chestName = (view: CaseView): string => (/^[А-ЯЁ][а-яё]+(ый|ий|ой)$/.test(view.title) ? t('{name} сундук', { name: view.title }) : view.title)

/** Каждое открытие даёт что-то одно, рубины или осколки (служба, `bonusFor`): две карточки «всегда» обещали бы оба. */
function bonusCoin(ranges: Coin[]): Coin[] {
  const [a, b] = [...ranges].filter((r) => r.max > 0).sort((x) => (x.kind === 'shards' ? -1 : 1))
  return a ? [{ ...a, always: true, ...(b ? { or: b } : {}) }] : []
}

/** Рубины и осколки ящика: то, что даёт каждое открытие, и то, что бывает вместо вещи. */
const coinsOf = (view: CaseView, data: CaseContents | null): Coin[] => [
  ...bonusCoin(prizeRanges(view.bonus ?? [])),
  ...prizeRanges(data?.consolation ?? view.consolation ?? []),
].filter((r) => r.max > 0)

/** «1 · 10» рядом с кнопкой: выбран один, цена на кнопке меняется (владелец 25.12.2026). */
function CountPick({ many, count, onPick }: { many: boolean; count: number; onPick: (many: boolean) => void }) {
  const t = useT()
  return (
    <span className="segs cw-count" role="radiogroup" aria-label={t('Сундуки')}>
      {[false, true].map((on) => (
        <button key={String(on)} type="button" role="radio" aria-checked={many === on} className={'seg' + (many === on ? ' on' : '')} data-track={on ? 'case_count_pack' : 'case_count_one'} onClick={() => onPick(on)}>
          {on ? count : 1}
        </button>
      ))}
    </span>
  )
}

/** Окно ящика: что внутри и кнопка, которая спишет рубины. */
function ContentsModal({ view, balance, busy: wait, sub, packs, onOpen, onClose, own, next, shaking = false }: { shaking?: boolean; view: CaseView; balance: number; busy: boolean; sub?: boolean; packs: readonly ShopPack[]; next?: NextCase; onOpen: (mode: CaseMode, how?: CaseHow) => void; onClose: () => void; own?: { count: number; busy: boolean; open: () => void } }) {
  const t = useT()
  const busy = wait || shaking
  const [data, setData] = useState<CaseContents | null>(() => contentsNow(view.id))
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    caseContents(view.id).then(setData, () => setFailed(true))
  }
  useEffect(load, [])
  // Открыл карточку — ролик едет целиком: пока читает состав и платит, он уже здесь.
  useEffect(() => warmFilm(view.id), [view.id])
  const pack = own || next ? null : packOf(view)
  const [many, setMany] = useState(false)
  const mode: CaseMode = pack && many ? 'pack' : 'one'
  const price = casePriceOf(view, mode)
  const gap = useGapSum(own || next || view.currency === 'shards' ? null : { caseId: view.id, count: caseCountOf(mode) }, price, balance, packs)
  // Код автора набрали и сразу нажали «Докупить»: окно закроется вместе с полем, поэтому код применяем до оплаты.
  const [binding, setBinding] = useState(false)
  const pay = () => {
    setBinding(true)
    void beforePayment().then(() => (setBinding(false), onOpen(mode, 'pay')))
  }
  return (
    <ChestWindow
      label={caseTitle(view)}
      name={chestName(view)}
      tone={caseTheme(view)}
      rarity={caseTopRarity(view)}
      chest={chestLookOf(view.id)}
      size={view.id === 'shards_small' ? 143 : undefined}
      cover={view.cover}
      items={data?.items ?? null}
      coins={coinsOf(view, data)}
      failed={failed}
      onRetry={load}
      retryKey={'case:' + view.id}
      onClose={onClose}
      onWarm={() => warmFilm(view.id)}
      shaking={shaking}
      count={pack ? <CountPick many={many} count={pack.count} onPick={setMany} /> : null}
      foot={
        own ? (
          <>
            <button className="btn lg primary sv-pbtn" disabled={own.busy} data-track="own_chest_open" onClick={own.open}>
              {t('Открыть (осталось {n})', { n: own.count })}
            </button>
            {next ? null : (
              <button className="rcs-link" disabled={busy} data-track="case_open" onClick={() => onOpen('one')}>
                {t('Купить за {n}', { n: view.price.toLocaleString(intlTag()) })}
              </button>
            )}
          </>
        ) : next ? (
          <button className="btn lg secondary sv-pbtn" data-track="case_next" onClick={next.open}>
            {t('Собрано')}
            <Icon id="i-arrow-r" />
            {next.title}
          </button>
        ) : gap ? (
          <>
            <button className="btn lg primary sv-pbtn bs-gap" disabled={busy || binding} data-track="buy_gap_case" data-id={view.id} onClick={pay}>
              <GapLabel short={gap.short} sum={gap.sum} />
            </button>
            <div className="cw-code">
              <AuthorCodeField />
            </div>
            <button className="rcs-link" disabled={busy} data-track="buy_gap_packs" onClick={() => onOpen(mode, 'packs')}>
              {t('Пакеты')}
            </button>
          </>
        ) : (
          <CasePrice view={mode === 'pack' ? { ...view, price, basePrice: view.multi!.basePrice, priceWas: view.multi!.priceWas } : view} balance={balance} busy={busy} sub={sub} size="lg" onOpen={() => onOpen(mode)} />
        )
      }
    />
  )
}

/* ── Открытие: общее для всех сундуков (components/chest/ChestFilm) ─────── */

/**
 * Открытие ящика: ролик его сундука, живой герой в выпавшей вещи (components/chest/ChestFilm).
 * «Ещё раз» — новое открытие тем же способом (после бесплатного — обычное).
 */
export function CaseOpening({
  view,
  balance,
  onBalance,
  onFail,
  onDone,
  onClose,
  onWear,
  demo,
  own,
  bought,
}: {
  view: CaseRun
  balance: number
  onBalance: (n: number) => void
  onFail: (e: unknown) => void
  /** Открытие завершено: обновить список кейсов. */
  onDone: () => void
  onClose: () => void
  onWear: (item: ItemRef) => void
  /** Только DEV (?casedemo=1): награды выдуманы, службу не зовём. */
  demo?: boolean
  /** Открывается свой сундук: «Открыть ещё» — только если свои остались, платный ящик в финале не предлагаем. */
  own?: { left: number; next: () => void }
  /** Куплен в игре: итог уже есть у службы, здесь его только показывают. `back` — «Вернуться в игру» в финале. */
  bought?: { result: () => Promise<CaseOpened>; back?: () => void }
}) {
  const t = useT()
  const [run, setRun] = useState(0)
  const openKey = useRef(caseOpenKeys(newRequestId))
  const [mode, setMode] = useState<CaseMode>(view.mode ?? 'one')
  const shards = view.currency === 'shards'
  const nextMode: CaseMode = mode === 'free' ? 'one' : mode
  const nextPrice = casePriceOf(view, nextMode)
  const asked = useRef<{ run: number; answer: Promise<RevealData> } | null>(null)
  // Номер открытия ждёт на диске, пока приз не показан.
  const paid = useRef<{ id: string; known: boolean } | null>(null)
  const put = (): string => {
    const id = run === 0 && view.paidAs ? view.paidAs : openKey.current.at(view, run)
    paid.current = { id, known: false }
    noteOpening(view.id, id)
    return id
  }
  const settled = () => {
    if (paid.current?.known) forgetOpening(paid.current.id)
  }
  useEffect(() => settled, [])
  const ask = (): Promise<RevealData> =>
    bought
      ? bought.result().then((r) => ({ opens: opensOf(r) }))
      : demo
        ? new Promise((ok) => window.setTimeout(() => ok({ opens: demoOpens() }), demoDelay()))
        : openCase(view.id, put(), { count: caseCountOf(mode), ...(mode === 'free' ? { free: true } : {}), expectedPrice: casePriceOf(view, mode) }).then(
            (r) => {
              if (paid.current) paid.current.known = true
              onBalance(r.balance)
              return { opens: opensOf(r) }
            },
            (e) => {
              // Служба отказала — списания не было. Молчит — номер остаётся: сундук мог и открыться.
              if (paid.current && /http 4\d\d/.test(String(e))) forgetOpening(paid.current.id)
              throw e
            },
          )
  const request = (attempt: number): Promise<RevealData> => {
    if (attempt) return ask()
    if (asked.current?.run !== run) asked.current = { run, answer: ask() }
    return asked.current.answer
  }
  const again = bought
    ? bought.back
      ? { primary: true, onClick: bought.back, node: <><Icon id="i-play" flat /> {t('Вернуться в игру')}</> }
      : undefined
    : own
      ? own.left > 0
        ? { primary: true, onClick: () => { own.next(); setRun((n) => n + 1) }, node: <>{t('Открыть ещё (осталось {n})', { n: own.left })}</> }
        : undefined
      : {
          primary: nextPrice <= balance,
          onClick: () => {
            if (nextPrice > balance && !demo) return onFail('insufficient')
            setMode(nextMode)
            setRun((n) => n + 1)
          },
          node: shardsShort(view, balance) ? (
            <>
              {t('Задания')}
              <ShardsHave view={view} balance={balance} size={18} />
            </>
          ) : (
            <>
              {t('Открыть ещё за')}
              {shards ? <Shard size={18} /> : <Ruby size={18} />}
              {nextPrice.toLocaleString(intlTag())}
            </>
          ),
        }
  return (
    <Suspense fallback={null}>
      <ChestFilm key={run} chest={view.id} title={view.title} color={caseHex(view)} again={again} request={request} onFail={onFail} onDone={onDone} onClose={onClose} onWear={onWear} />
    </Suspense>
  )
}
