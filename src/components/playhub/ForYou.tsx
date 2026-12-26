import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { SECTION_VISUAL } from '../catalog/sections'
import { api, hasMillidaAccount } from '../../lib/api'
import { fmtN } from '../../lib/format'
import { priceLabel } from '../../lib/premium'
import { openHosting } from '../../state/hostingEntry'
import { noteMyServers } from '../../state/playInvite'
import type { LobbyMode } from '../../state/lobbyMode'
import type { HostServer } from '../../screens/Hosting'
import { HostPlanPicker } from '../HostPlanPicker'
import { ONEBLOCK_ART } from './modeIcon'
import { ONEBLOCK_PACK, exclusiveOrder, isExclusive, isOwnServerPack, ownServerTagline, pinnedPacks } from './data'
import { ANARCHY, OWN_SERVER_MODE } from '../../lib/ownServer'
import { useWideShot } from '../../lib/wideShot'
import { AnarchyArt, anarchyOnlineShown } from './AnarchyTile'
import { headCells, libraryShelf } from './placement'
import { PRISON_SLUG, type FeaturedSpot } from './featured'
import { useAnarchy } from '../../lib/anarchy'
import { usePromo, type ForYouCard } from '../../state/promo'
import type { HubPack } from './data'
import { ArcaniaCard, ArcaniaCover, PremiumSkinCard } from '../arcania/ArcaniaCard'
import { isArcania2, useArcania2Live } from '../../lib/arcaniaRelease'
import { PackTileArt } from './packArt'
import { BannerCarousel } from '../v8/BannerCarousel'
import type { BannerCarouselSlide } from '../v8/BannerCarousel'
import { ABONENT_SLUG } from '../abonent/content'
import { trackImpression } from '../../lib/uiTrack'
import { track } from '../../lib/telemetry'
import { loadListing } from '../catalog/site'
import type { SiteCard, SiteSlug } from '../catalog/site'
import {
  RECS_EXPERIMENT,
  RECS_LOG_KEY,
  RECS_UID_KEY,
  RECS_WEIGHTS,
  affinityOf,
  dayIndex,
  exposureOf,
  feedSeed,
  hashStr,
  logClick,
  logSeen,
  mixFeed,
  parseLog,
  recentKeys,
  rng,
  variantOf,
} from '../../lib/recsMix'
import type { FeedItem, FeedWhy, RecsLog } from '../../lib/recsMix'
import { readSignals } from '../../lib/recsSignals'
import { t, useMarketOffers, useT } from '../../i18n'

/**
 * «Рекомендуем» (бывшее «Для тебя»; владелец 30.09.2026, 15:06 — тот же блок,
 * что на millida.net/katalog): четыре ряда карточек вида «Мои сборки» с меткой
 * типа на обложке. Первыми всегда баннер хостинга, эксклюзивы (Arcania Labs
 * первой) и наш OneBlock, дальше лента — карты на прохождение с друзьями и
 * сборки; их порядок меняется раз в сутки, у всех игроков одинаково.
 */

/**
 * Четыре ряда по 5 клеток (владелец 30.09.2026, 15:06 — как «Рекомендуем» на
 * millida.net/katalog): хостинг на две клетки, эксклюзивы, наш OneBlock, дальше
 * лента. Узкое окно прячет лишние ряды само (fy-grid).
 */
const SHOWN = 15
/** Эксклюзивов в голове: Arcania и ещё один, второй меняется по дням (владелец 30.09.2026, 15:42). */
const EXCL = 2
/**
 * Разделы ленты — как на millida.net/katalog: сборки, карты, ресурс-паки,
 * шейдеры, моды, датапаки. Серверов в ленте нет — только наш OneBlock в голове.
 */
// Только сборки (07.10.2026): карты, моды, паки и шейдеры живут в каталоге — в библиотеке они мешали выбору и не продают.
const FEED_SECTIONS: SiteSlug[] = []
const SECTION_TAG: Record<string, string> = {
  get modpacks() { return t('Сборка') },
  get maps() { return t('Карта') },
  get 'texture-packs'() { return t('Ресурс-пак') },
  get shaders() { return t('Шейдер') },
  get mods() { return t('Мод') },
  get 'data-packs'() { return t('Дата-пак') },
}
const LOADER: Record<string, string> = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' }
/** Порог качества ленты, как на сайте: картинка и тысяча скачиваний. */
const MIN_DOWNLOADS = 1000

type FeedData = { kind: 'pack'; pack: HubPack } | { kind: 'card'; section: string; card: SiteCard }

function store<T>(read: () => T, fallback: T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}

/** Постоянный id этого компьютера для группы A/B и зерна ленты; с аккаунтом не связан. */
function recsUid(): string {
  return store(() => {
    let id = localStorage.getItem(RECS_UID_KEY)
    if (!id || !/^[a-z0-9]{8,32}$/.test(id)) {
      id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36)
      localStorage.setItem(RECS_UID_KEY, id)
    }
    return id
  }, 'anon')
}
const readLog = () => store(() => parseLog(localStorage.getItem(RECS_LOG_KEY)), parseLog(null))
const writeLog = (log: RecsLog) => store(() => localStorage.setItem(RECS_LOG_KEY, JSON.stringify(log)), undefined)

const img = (src: string | null | undefined) =>
  src ? (
    <img
      src={src}
      alt=""
      decoding="async"
      draggable={false}
      onError={(e) => {
        e.currentTarget.style.visibility = 'hidden'
      }}
    />
  ) : null

/** Our pack without a cover in its list entry: its own shot or icon, never an empty frame. */
const packArt = (p: HubPack) => (p.origin === 'millida' && !p.coverUrl ? <PackTileArt slug={p.slug || p.id} title={p.title} cover={null} /> : img(p.coverUrl))

interface CardProps {
  wide?: boolean
  /** Аналитика: тип карточки (pack|premium|map|mode|own_server|hosting), её id и место в ряду. */
  kind: string
  id: string
  pos?: number
  art: ReactNode
  tag: string
  gold?: boolean
  excl?: boolean
  /** Наш сервер (OneBlock): зелёная метка и свечение — не путать с эксклюзивами. */
  own?: boolean
  /** Раздел каталога (slug сайта): значок и цвет метки типа. */
  section?: string
  title: string
  meta?: ReactNode
  onClick: () => void
}

function Card({ art, tag, gold, excl, own, section, title, meta, onClick, wide, kind, id, pos }: CardProps) {
  const t = useT()
  const ruContent = useMarketOffers('ru-content')
  const vis = section ? SECTION_VISUAL[section as keyof typeof SECTION_VISUAL] : undefined
  return (
    <button
      className={'ph-card fy-card' + (wide ? ' fy-wide' : '') + (gold || excl ? ' is-excl' : '') + (own ? ' is-own' : '')}
      data-sound="nav"
      data-kind={kind}
      data-id={id}
      data-pos={pos}
      data-src="foryou"
      onClick={onClick}
    >
      <span className="ph-card-art">
        {art}
        {/* Метка на обложке (владелец 30.09.2026): эксклюзив — корона, тип — значок и цвет раздела. */}
        <span
          className={'ph-card-tag' + (own ? ' own' : gold ? ' gold' : excl ? ' excl' : vis ? ' sec' : '')}
          style={!gold && !excl && vis ? ({ '--tag-c': vis.tint } as CSSProperties) : undefined}
        >
          {own ? <Icon id="i-play" /> : gold || excl ? <Icon id="i-crown" /> : vis ? <PxIcon name={vis.px} size={14} className="px-icon" /> : null}
          {tag}
        </span>
        {/* Наши сборки переведены (08.10.2026): «На русском» на каждой Arcania Labs. */}
        {ruContent && (gold || excl) ? <span className="ph-card-ru">{t('На русском')}</span> : null}
      </span>
      <span className="ph-card-body">
        <b>{title}</b>
        {meta ? <span className="ph-card-meta">{meta}</span> : null}
      </span>
    </button>
  )
}

const Skel = () => (
  <span className="ph-card skel-card" aria-hidden="true">
    <span className="ph-card-art skel"></span>
    <span className="ph-card-body">
      <span className="skel skel-line" style={{ width: '60%' }}></span>
      <span className="skel skel-line" style={{ width: '35%', height: 9 }}></span>
    </span>
  </span>
)

/** Лицо OneBlock — фон и логотип баннера «Режимов», как на mcru.me. */
function ObArt() {
  return (
    <span className="fy-ob">
      <img src={ONEBLOCK_ART.bg} alt="" draggable={false} />
      <img className="fy-ob-logo" src={ONEBLOCK_ART.logo} alt="" draggable={false} />
    </span>
  )
}

type Pick = { key: string; why: FeedWhy | 'preview' | 'server'; node: ReactElement<CardProps> }

let lastCols = 6
const cellSpans = new Map<string, number>()

export function ForYou({
  bare,
  expanded,
  on,
  arcania,
  exclusives = [],
  premiumWait,
  packs,
  oneblockOnline,
  anarchyOnline,
  featured = { kind: 'anarchy' },
  partners = false,
  oneblock = false,
  onPack,
  onMode,
  onItem,
  onMore,
}: {
  /** Без головы ряда (хостинг, анархия, OneBlock) — они в баннере библиотеки (HubHero). */
  bare?: boolean
  /** «Рекомендации» раскрыты целиком (иначе две строки). */
  expanded?: boolean
  /** «Ещё» — последняя клетка ряда: весь каталог во вкладке «Ресурсы». */
  onMore?: () => void
  on: boolean
  arcania: HubPack | null
  /** Платные сборки Millida, Arcania первой: голова ленты после хостинга. */
  exclusives?: HubPack[]
  /** Премиум ещё грузится — на месте Arcania скелет. */
  premiumWait: boolean
  /** Бесплатные сборки Millida от самых популярных. */
  packs: HubPack[]
  oneblockOnline: number | null
  anarchyOnline: number | null
  /** Whose turn the anarchy card is: on PrisonRPG's turn its pack takes the cell. */
  featured?: FeaturedSpot<HubPack>
  /** Блок «Рекомендации» (bare): наши серверы идут первыми, пока партнёры включены. */
  partners?: boolean
  /** Карточка OneBlock в каталоге опубликована — плитка есть. */
  oneblock?: boolean
  /** Запуск своего сервера — сейчас баннер ведёт в хостинг, оставлено для совместимости. */
  onPlay?: (m: LobbyMode) => void
  onPack: (p: HubPack) => void
  onMode: (cat: string) => void
  onMap?: (name: string) => void
  /** Материал каталога из ленты — его страница в каталоге Millida. */
  onItem: (section: string, card: SiteCard) => void
}) {
  const t = useT()
  const arc2 = useArcania2Live()
  const fyHead = usePromo((s) => s.promo.forYou)
  const an = useAnarchy()
  const [list, setList] = useState<HostServer[] | 'none' | null>(null)
  const [picker, setPicker] = useState<false | 'paid' | 'free'>(false)
  // Колонок в сетке сейчас: ряды «Рекомендаций» заполняются целиком вместе с «Ещё».
  const gridRef = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(() => lastCols)
  useEffect(() => {
    const el = gridRef.current
    if (!el || !bare) return
    // Первый раз наблюдатель зовёт сам, до показа кадра и с готовой вёрсткой: отдельное чтение здесь считало бы её заново.
    const ro = new ResizeObserver(() => setCols((lastCols = Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [bare])
  // «Рекомендации» — ровно две строки: лишние клетки прячем по факту (двойная «Свой сервер» считается за две, пустая — за ноль).
  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el || !bare) return
    // Ширину клетки задаёт её класс, поэтому спрашиваем один раз на класс и раскладку: чтение стилей посреди вставки экрана стоило 5 мс на каждый возврат.
    const cells = Array.from(el.children) as HTMLElement[]
    const spans = cells.map((c) => {
      const kind = cols + '|' + c.className
      const was = cellSpans.get(kind)
      if (was) return was
      const span = Math.max(1, parseInt(getComputedStyle(c).gridColumnEnd.replace('span', '').trim(), 10) || 1)
      cellSpans.set(kind, span)
      return span
    })
    let used = 0
    cells.forEach((c, i) => {
      const fits = expanded || used + spans[i]! <= cols * 2
      if (fits) used += spans[i]!
      const display = fits ? '' : 'none'
      if (c.style.display !== display) c.style.display = display
    })
  })
  const [cards, setCards] = useState<Record<string, SiteCard[]>>({})
  const load = async () => {
    if (!hasMillidaAccount()) {
      setList('none')
      return
    }
    try {
      const r = await api<HostServer[]>('/hosting/servers/me')
      const arr = Array.isArray(r) ? r : []
      noteMyServers(arr)
      setList(arr.length ? arr : 'none')
    } catch (e) {
      console.warn('[hub] servers/me', e)
      setList((l) => l || 'none')
    }
  }
  useEffect(() => {
    if (on) void load()
  }, [on])

  // Пулы ленты — популярное каталога Millida по разделам (кэш каталога лаунчера).
  useEffect(() => {
    if (!on) return
    let alive = true
    void Promise.all(
      FEED_SECTIONS.map((section) =>
        loadListing({ section, sort: 'popular', page: 1, perPage: 30 })
          .then((l) => [section, l.items] as const)
          .catch(() => [section, [] as SiteCard[]] as const),
      ),
    ).then((rows) => alive && setCards(Object.fromEntries(rows)))
    return () => {
      alive = false
    }
  }, [on])

  // Кто смотрит и какой сегодня день: группа A/B, зерно, журнал, сигналы.
  const day = dayIndex()
  const ab = useMemo(() => {
    const uid = recsUid()
    const variant = variantOf(uid)
    const log = readLog()
    const sig = readSignals()
    return {
      variant,
      seed: feedSeed(uid, day, variant),
      recent: recentKeys(log, day),
      exposure: exposureOf(log, day),
      affinity: affinityOf({ visits: sig.visits, installs: sig.installs }),
    }
  }, [day])

  // а) Баннер хостинга на две клетки — всегда один и тот же, как реклама
  // (владелец 24.09.2026, 17:47). Нажатие — в хостинг, там все свои серверы.
  const nServers = Array.isArray(list) ? list.length : 0
  const own: ReactNode = (
    <div
      key="own"
      className="ph-card fy-wide fy-host"
      data-sound="open"
      data-track="foryou_hosting"
      data-kind="hosting"
      data-id={nServers ? 'my_servers' : 'create_server'}
      data-pos={0}
      data-src="foryou"
      onClick={() => (nServers ? openHosting('foryou_hosting') : setPicker('paid'))}
    >
      <img className="fy-host-art" src="/lobby/duo@2x.webp" alt="" draggable={false} />
      <span className="fy-host-body">
        <span className="fy-host-ic" aria-hidden="true">
          <Icon id="i-server" />
        </span>
        <b>{nServers ? t('Мой сервер') : t('Создать сервер')}</b>
        <span className="fy-host-line">{nServers ? t('Открыть и играть') : t('Бесплатно 4 часа в день')}</span>
        <span className="btn md primary fy-host-cta">{nServers ? t('Открыть') : t('Создать')}</span>
      </span>
    </div>
  )

  // б) Эксклюзивы: Arcania Labs первой, сразу за ней закреплённые сборки, дальше ещё платные.
  const pinned = arcania ? pinnedPacks(packs) : []
  const rest0 = exclusives.filter((p) => p !== arcania && p.id !== arcania?.id)
  const rot = rest0.length ? Math.floor(rng(hashStr(ab.seed + ':head'))() * rest0.length) : 0
  const head = [arcania, ...pinned, ...exclusiveOrder(rest0, rot)].filter((p): p is HubPack => !!p).slice(0, EXCL + pinned.length)
  const packNode = (p: HubPack, i: number): ReactNode =>
    p === arcania && isArcania2(p.slug || p.id, arc2) ? (
      <ArcaniaCard key={'excl:' + p.id} meta={priceLabel(p) || t('Премиум')} pos={fyHead.length + i} onClick={() => onPack(p)} />
    ) : p.premium && p.premiumCard ? (
      <PremiumSkinCard
        key={'excl:' + p.id}
        id={p.slug || p.id}
        title={p.title}
        meta={priceLabel(p) || t('Премиум')}
        video={p.coverVideo}
        poster={p.coverUrl}
        pos={fyHead.length + i}
        onClick={() => onPack(p)}
      />
    ) : p.premium ? (
      <Card
        key={'excl:' + p.id}
        kind="premium"
        id={p.slug || p.id}
        pos={fyHead.length + i}
        tag="Arcania Labs"
        gold
        excl
        art={packArt(p)}
        title={p.title}
        meta={priceLabel(p) || t('Премиум')}
        onClick={() => onPack(p)}
      />
    ) : (
      <Card
        key={'pin:' + p.id}
        kind="pack"
        id={p.slug || p.id}
        pos={fyHead.length + i}
        tag={t('Сборка')}
        section="modpacks"
        art={packArt(p)}
        title={p.title}
        meta={[p.loader, p.mcVersion].filter(Boolean).join(' · ') || p.tagline}
        onClick={() => onPack(p)}
      />
    )
  const labs: ReactNode[] = head.length ? head.map(packNode) : premiumWait ? [<Skel key="labs" />] : []

  // Лента — смеситель (lib/recsMix.ts): интерес к разделам, исследование,
  // новизна по дням и журналу показов, не больше двух одного раздела подряд.
  const headKey = head.map((p) => p.id).join(',')
  const rotated = useMemo<Pick[]>(() => {
    const packKey = (p: HubPack) => 'modpacks/' + (p.slug || p.id)
    const taken = new Set(head.map(packKey))
    if (featured.kind === 'prisonrpg' && fyHead.includes(ANARCHY.mode)) taken.add(packKey(featured.pack))
    // Черновики для тестировщика — всегда в начале: иначе ротация прятала проверяемую сборку.
    const previews = packs.filter((p) => p.preview && !taken.has(packKey(p)))
    // Our partner servers stand right after them: a pack without downloads yet would sink below the fold.
    const servers = packs.filter((p) => !p.preview && isOwnServerPack(p.slug) && !taken.has(packKey(p)))
    const sections: Record<string, FeedItem<FeedData>[]> = {
      modpacks: packs
        .filter((p) => !p.preview && !isOwnServerPack(p.slug) && p.slug !== ONEBLOCK_PACK && !/one\s?-?block/i.test(p.slug || p.title))
        .slice(0, 40)
        .map((p) => ({
          key: packKey(p),
          section: 'modpacks',
          ok: !!p.coverUrl && (p.origin === 'millida' || (p.downloads || 0) >= MIN_DOWNLOADS),
          data: { kind: 'pack', pack: p },
        })),
    }
    for (const sec of FEED_SECTIONS)
      sections[sec] = (cards[sec] || [])
        .filter((c) => !/one\s?-?block/i.test(c.slug + ' ' + c.title))
        .map((c) => ({
          key: sec + '/' + c.slug,
          section: sec,
          ok: !!(c.cover || c.icon) && Math.max(c.downloads || 0, c.sourceDownloads || 0) >= MIN_DOWNLOADS,
          data: { kind: 'card', section: sec, card: c },
        }))
    const n = SHOWN - headCells(fyHead) - EXCL - 1 - previews.length - servers.length
    const feed = mixFeed<FeedData>({
      sections,
      personal: [],
      n: Math.max(0, n),
      seed: ab.seed,
      weights: RECS_WEIGHTS[ab.variant],
      affinity: ab.affinity,
      exposure: ab.exposure,
      recent: ab.recent,
      taken,
    })
    const packCard = (p: HubPack, why: FeedWhy | 'preview' | 'server'): Pick => ({
      key: packKey(p),
      why,
      node: (
        <Card
          key={'pack:' + p.id}
          kind={p.premium ? 'premium' : 'pack'}
          id={p.slug || p.id}
          tag={isOwnServerPack(p.slug) ? t('Наш сервер') : isExclusive(p.slug) ? 'Arcania Labs' : t('Сборка')}
          own={isOwnServerPack(p.slug)}
          excl={isExclusive(p.slug)}
          section="modpacks"
          art={packArt(p)}
          title={p.title}
          meta={ownServerTagline(p.slug) || [p.loader, p.mcVersion].filter(Boolean).join(' · ') || p.tagline}
          onClick={() => onPack(p)}
        />
      ),
    })
    const siteCard = (section: string, c: SiteCard, key: string, why: FeedWhy): Pick => ({
      key,
      why,
      node: (
        <Card
          key={key}
          kind={section}
          id={c.slug}
          tag={SECTION_TAG[section] || t('Каталог')}
          section={section}
          art={img(c.cover || c.icon)}
          title={c.title}
          meta={[LOADER[(c.loaders[0] || '').toLowerCase()], c.versions[0]].filter(Boolean).join(' · ') || undefined}
          onClick={() => onItem(section, c)}
        />
      ),
    })
    return [
      ...previews.map((p) => packCard(p, 'preview')),
      ...servers.map((p) => packCard(p, 'server')),
      ...feed.map((f) => (f.item.data.kind === 'pack' ? packCard(f.item.data.pack, f.why) : siteCard(f.item.data.section, f.item.data.card, f.item.key, f.why))),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ab, cards, packs, headKey, onPack, onItem, fyHead, featured.kind])

  // Хостинг занимает две клетки, OneBlock и «Ещё» — по одной.
  // Без головы — ровно два ряда по шесть: премиум, лента и «Ещё».
  // «Рекомендации» (bare, владелец 25.11.2026): «Свой сервер» на две клетки, Arcania, OneBlock, Абонент, PrisonRPG, дальше популярные сборки. Анархии здесь нет.
  const abonent = bare ? [...exclusives, ...packs].find((p) => (p.slug || p.id) === ABONENT_SLUG) || null : null
  const prison = bare && partners ? packs.find((p) => p.slug === PRISON_SLUG) || null : null
  // первые две клетки — баннер-карусель (Arcania, OneBlock, Абонент, хостинг), дальше по одной
  const lead = bare ? (prison ? 3 : 2) : 0
  const tailLabs = bare ? head.filter((p) => p !== arcania && p !== abonent).map((p) => packNode(p, 0)) : []
  const rest = bare ? (expanded ? 60 : cols * 2) : SHOWN - headCells(fyHead) - 1 - labs.length
  // Без головы (библиотека): наши сборки по популярности подряд, без смесителя разделов — он резал ряд до двух.
  const plain = useMemo<Pick[]>(() => {
    if (!bare) return []
    const taken = new Set(head.map((p) => p.id))
    return libraryShelf(packs.filter((p) => !taken.has(p.id) && p.id !== abonent?.id && !isOwnServerPack(p.slug) && p.slug !== ONEBLOCK_PACK))
      .map((p): Pick => ({
        key: 'modpacks/' + (p.slug || p.id),
        why: p.preview ? 'preview' : 'popular',
        node: (
          <Card
            key={'mp:' + p.id}
            kind="pack"
            id={p.slug || p.id}
            tag={t('Сборка')}
            section="modpacks"
            art={packArt(p)}
            title={p.title}
            meta={[p.loader, p.mcVersion].filter(Boolean).join(' · ') || p.tagline}
            onClick={() => onPack(p)}
          />
        ),
      }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bare, packs, headKey, abonent?.id])
  const off = bare ? lead + tailLabs.length : fyHead.length + labs.length
  const shownAll = (bare ? plain : rotated).slice(0, rest)
  // Библиотека: только полные ряды — одинокая плитка в последнем ряду выглядит как дыра (владелец 15.12 22:03).
  // баннер в Библиотеке занимает 2×2 клетки (16.12 02:03): в счёте клеток он на 2 больше, чем в `off`
  const offCells = off + (bare && cols > 2 ? 2 : 0)
  const fullCells = Math.floor((offCells + shownAll.length) / cols) * cols
  const shown = bare && cols > 1 && fullCells > offCells ? shownAll.slice(0, fullCells - offCells) : shownAll

  // OneBlock — наш сервер, первым в ряду (владелец 30.09.2026, 21:04): он не
  // эксклюзив-сборка, у него своя зелёная метка.
  const obNode = (
        <Card
          key="oneblock"
          pos={fyHead.indexOf(OWN_SERVER_MODE)}
          kind="mode"
          id="ONEBLOCK"
          tag={t('Наш сервер')}
          own
          art={<ObArt />}
          title="OneBlock"
          meta={
            oneblockOnline && oneblockOnline >= 20 ? (
              <>
                <span className="ph-dot" aria-hidden="true"></span>
                {t('{n} играют', { n: fmtN(oneblockOnline) })}
              </>
            ) : (
              t('Выживи на одном блоке')
            )
          }
          onClick={() => onMode('ONEBLOCK')}
        />
      )

  const arcWide = useWideShot(arcania?.id)
  const aboWide = useWideShot(abonent?.id)
  const bannerSlides: BannerCarouselSlide[] = bare
    ? ([
        arcania && {
          id: arcania.slug || arcania.id,
          kind: 'premium',
          title: arcania.title,
          line: t('Огромная сборка на прохождение'),
          cta: t('Открыть'),
          tag: t('Премиум'),
          side: 'left',
          focus: '50% 20%',
          ...(arcWide ? { image: arcWide } : isArcania2(arcania.slug || arcania.id, arc2) || !arcania.coverUrl ? { art: isArcania2(arcania.slug || arcania.id, arc2) ? <ArcaniaCover /> : packArt(arcania) } : { image: arcania.coverUrl }),
          onClick: () => onPack(arcania),
        },
        partners &&
          oneblock && {
            id: 'ONEBLOCK',
            kind: 'mode',
            title: 'OneBlock',
            line: t('Наш сервер: выживи на одном блоке'),
            cta: t('Играть'),
            tag: t('Наш сервер'),
            side: 'left',
            art: <ObArt />,
            onClick: () => onMode('ONEBLOCK'),
          },
        abonent && {
          id: abonent.slug || abonent.id,
          kind: 'premium',
          title: abonent.title,
          line: t('Хоррор-сборка для Minecraft'),
          cta: t('Открыть'),
          tag: t('Премиум'),
          side: 'left',
          ...(aboWide ? { image: aboWide } : abonent.coverUrl ? { image: abonent.coverUrl } : { art: packArt(abonent) }),
          onClick: () => onPack(abonent),
        },
        {
          id: 'create_server',
          kind: 'hosting',
          title: t('Свой сервер за минуту'),
          line: t('Играй с друзьями, карта в один клик'),
          cta: nServers ? t('Открыть') : t('Создать'),
          tag: t('Хостинг'),
          // свой арт баннера: друзья на фоне зимнего мира, не та же картинка, что на плитке
          art: (
            <span className="bc-host-art">
              <img src="/lobby/world.webp" alt="" draggable={false} decoding="async" />
              <img className="bc-host-duo" src="/lobby/duo@2x.webp" alt="" draggable={false} decoding="async" />
            </span>
          ),
          side: 'left',
          onClick: () => openHosting('hub_spot_hosting'),
        },
      ] as Array<BannerCarouselSlide | false | null | undefined>).filter((x): x is BannerCarouselSlide => !!x)
    : []

  const prisonNode = (p: HubPack) => (
    <Card
      key="prisonrpg"
      pos={fyHead.indexOf(ANARCHY.mode)}
      kind="pack"
      id={p.slug || p.id}
      tag={t('Наш сервер')}
      own
      section="modpacks"
      art={img(p.coverUrl)}
      title={p.title}
      meta={
        anarchyOnlineShown(p.online) ? (
          <>
            <span className="ph-dot" aria-hidden="true"></span>
            {t('{n} играют', { n: fmtN(p.online) })}
          </>
        ) : (
          ownServerTagline(p.slug) || p.tagline
        )
      }
      onClick={() => onPack(p)}
    />
  )

  const anNode =
    featured.kind === 'prisonrpg' ? (
      prisonNode(featured.pack)
    ) : featured.kind === 'wait' ? (
      <Skel key="anarchy" />
    ) : (
    <Card
      key="anarchy"
      pos={fyHead.indexOf(ANARCHY.mode)}
      kind="own_server"
      id={ANARCHY.mode}
      tag={t('Наш сервер')}
      own
      art={<AnarchyArt />}
      title={an.name}
      meta={
        anarchyOnlineShown(anarchyOnline) ? (
          <>
            <span className="ph-dot" aria-hidden="true"></span>
            {t('{n} играют', { n: fmtN(anarchyOnline) })}
          </>
        ) : (
          an.tagline
        )
      }
      onClick={() => onMode(ANARCHY.mode)}
    />
    )
  const headNodes: Record<ForYouCard, ReactNode> = { hosting: own, [ANARCHY.mode]: anNode, [OWN_SERVER_MODE]: obNode }

  // Показ блока для CTR: один раз на набор карточек, когда ряд собран. Тот же
  // показ пишет журнал новизны (не повторять завтра) и группу A/B.
  const ownKey = list === null ? null : 'hosting'
  const shownKey = shown.map((x) => x.key).join(',')
  useEffect(() => {
    if (!on || !ownKey || !packs.length) return
    trackImpression('foryou', [ownKey, ...head.map((p) => (p.premium ? 'premium:' : 'modpacks/') + (p.slug || p.id)), ...shown.map((x) => x.key)], 'playhub')
    writeLog(logSeen(readLog(), shown.filter((x) => x.why !== 'server' && x.why !== 'preview').map((x) => x.key), day))
    track('impression', { section: 'recs_view', exp: RECS_EXPERIMENT, variant: ab.variant, cards: shown.length, surface: 'playhub' })
  }, [on, ownKey, shownKey, head.map((p) => p.id).join(',')])

  const onClickCapture = (e: import('react').MouseEvent<HTMLDivElement>) => {
    const b = (e.target as Element | null)?.closest?.<HTMLElement>('[data-src="foryou"]')
    if (!b) return
    const pos = Number(b.dataset.pos) || 0
    const x = pos >= off ? shown[pos - off] : null
    if (x && x.key.includes('/') && !x.key.startsWith('server/')) writeLog(logClick(readLog(), x.key, day))
    track('ui_click', {
      id: 'recs_click',
      exp: RECS_EXPERIMENT,
      variant: ab.variant,
      why: x ? x.why : b.dataset.kind || '',
      section: x ? x.key.split('/')[0]! : b.dataset.kind || '',
      pos,
    })
  }

  return (
    <>
      <div ref={gridRef} className={'hub-grid fy-grid' + (bare ? ' fy-bare' : '')} data-section="foryou" onClickCapture={onClickCapture}>
        {bare ? (
          <>
            {bannerSlides.length ? <BannerCarousel key="banner" className="fy-banner" track="foryou" slides={bannerSlides} /> : premiumWait ? <Skel key="arc" /> : null}
            {prison ? prisonNode(prison) : null}
            {tailLabs}
          </>
        ) : (
          <>
            {fyHead.map((k) => headNodes[k])}
            {labs}
          </>
        )}
        {shown.map((x, i) => cloneElement(x.node, { pos: off + i }))}
        {onMore ? (
          <button className="ph-card fy-card fy-more" data-sound="nav" data-track="foryou_more" onClick={onMore}>
            <span className="fy-more-ic">
              <Icon id="i-chev-r" />
            </span>
            <b>{t('Ещё')}</b>
            <span className="ph-card-meta">{t('Весь каталог')}</span>
          </button>
        ) : null}
        {!packs.length && rotated.length < rest ? Array.from({ length: rest - rotated.length }, (_, i) => <Skel key={'sk' + i} />) : null}
      </div>
      {picker ? (
        <HostPlanPicker
          mode="create"
          focus={picker}
          freeServer={null}
          onOpenServer={() => openHosting('foryou_picker')}
          onClose={() => setPicker(false)}
          onDone={() => setTimeout(() => void load(), 1500)}
        />
      ) : null}
    </>
  )
}
