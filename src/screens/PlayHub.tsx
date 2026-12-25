import '../styles/15-hub-grid.css'
import { Under } from '../motion/Under'
import { HubStage } from '../stage/HubStage'
import { useListShade } from '../stage/scenes'
import type { StageItem } from '../stage/store'
import { NEWEST, modeScene as stageScene } from '../lib/sceneArt'
import { useTopBar } from '../state/topbar'
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { modeBackground, modeLook } from '../components/playhub/modeArt'
import { modeScene } from '../components/iso/modeScenes'
import { modeIcon } from '../components/playhub/modeIcon'
import { Icon } from '../components/Icon'
import { noteVisitKind, noteVisitSection } from '../lib/recsSignals'
import { sectionBySlug } from '../components/catalog/site'
import { openExt } from '../lib/api'
import { useGridCols } from '../lib/useGridCols'
import { RATING_ADD_URL, RATING_BOOST_URL } from './Servers'
import { openItem } from '../components/catalog/itemStore'
import { fmtN, plural } from '../lib/format'
import { openModal, setScreen } from '../state/ui'
import { useProfiles } from '../state/profiles'
import { premiumMode, sameMode, serverMode, useLobby } from '../state/lobbyMode'
import type { LobbyMode } from '../state/lobbyMode'
import { packFromCatalog } from '../lib/premium'
import { playMode } from '../lib/lobbyPlay'
import type { MillidaPack } from '../ipc/commands'
import type { SnapshotServer } from '../lib/snapshot'
import {
  OWN_SERVER,
  blockArt,
  loadCatalogPacks,
  loadLiveModes,
  loadModrinthPacks,
  loadOwnOnline,
  loadPackServer,
} from '../components/playhub/data'
import type { FeedSort, HubPack, LiveMode, ModeStats, ServerModeDef } from '../components/playhub/data'
import { HeroSkel } from '../components/playhub/HubTop'
import { PackPage, isPromoPage, prefetchPackPage } from '../components/playhub/PackPage'
import { diskGet, diskSet } from '../lib/diskCache'
import { backfillPackIcons } from '../lib/packIcons'
import { setPackPrefetcher } from '../components/catalog/packPrefetch'
import { MyBuildCard, MyServersTile, TakeAllCard, useMyBuilds } from '../components/playhub/MyBuilds'
import { VersionsView } from '../components/versions/VersionsView'
import { ServerFeed } from '../components/playhub/ServerFeed'
import { ServerTile, ServerTileSkel } from '../components/playhub/ServerTile'
import { ModeTile } from '../components/playhub/ModeTile'
import { useHubTab } from '../components/playhub/hubTab'
import type { HubSection } from '../components/playhub/hubTab'
import { ALL_CATEGORIES, ANY_LOADER, ANY_VERSION, useMods } from '../state/mods'
import { ForYou } from '../components/playhub/ForYou'
import { HostPromo, MapThemeRows } from '../components/catalog/CatalogMain'
import { CatalogPane } from './Mods'
import { OwnServerTile } from '../components/playhub/OwnServerButton'
import { track } from '../lib/telemetry'
import { ANARCHY, ONEBLOCK_PACK, anarchyMode, modeAction, ownServerMode, targetsOwnServer } from '../lib/ownServer'
import { loadAnarchyOnline } from '../lib/anarchy'
import { PrisonTile } from '../components/playhub/PrisonTile'
import { PIXELMON_SLUG, PRISON_SLUG, featuredSpot } from '../components/playhub/featured'
import { shelfOrder, withPrison } from '../components/playhub/placement'
import '../styles/pixel/playhub.css'
import '../styles/21-v8-library.css'
import '../styles/pixel/toggles.css'
import { OwnModeTile, heroSlides } from '../components/playhub/HubHero'
import { useAnarchy } from '../lib/anarchy'
import { openBuildSettings } from '../state/instance'
import { langKey } from '../lib/langKey'
import { t, useLocale, useMarketOffers, useT } from '../i18n'
import { LoadFail } from '../components/loadfail/LoadFail'
import { Section } from '../components/v8/Section'
import { Tile } from '../components/v8/Tile'
import { TileShelf } from '../components/v8/TileGrid'
import { ARCANIA2_SLUG, ARCANIA_SLUG, isArcania2, useArcania2Live, withoutArcaniaLegacy } from '../lib/arcaniaRelease'
import { enterArcania } from '../components/arcania/transition'
import { BEDROCK_PLATFORM, useEdition } from '../state/edition'
import { searchQ } from '../lib/searchQuery'

/**
 * «Во что играем», версия 6 (владелец 30.09.2026, 15:06 — те же блоки и
 * порядок, что у главной millida.net/katalog): «Мои сборки» обычными
 * карточками с обложкой (нет сборок — полка версий Minecraft) → «Категории»
 * маленькими кнопками → «Рекомендуем» в четыре ряда (хостинг, эксклюзивы,
 * OneBlock, лента) → «Режимы» (пиксельные значки, баннер OneBlock) →
 * «Играть вдвоём» → «Серверы».
 * «Новая сборка» и «Импорт» — в верхней полосе хаба (PlayhubBar).
 * «Продолжить» здесь нет: продолжение — кнопка «Играть» в лобби.
 */

/** Сетка плиток режимов на экране «Играть»: выключена по приказу владельца, код оставлен. */
const SHOW_MODES = false

function CardSkel({ n }: { n: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="ph-card skel-card" aria-hidden="true">
          <span className="ph-card-art skel"></span>
          <span className="ph-card-body">
            <span className="skel skel-line" style={{ width: '60%' }}></span>
            <span className="skel skel-line" style={{ width: '35%', height: 9 }}></span>
          </span>
        </span>
      ))}
    </>
  )
}

function Players({ n, approx }: { n: number; approx?: boolean }) {
  return (
    <>
      <span className="ph-dot" aria-hidden="true"></span>
      {(approx ? '~' : '') + fmtN(n)}
    </>
  )
}

const servers = (n: number) => plural(n, t('{n} сервер', { n: fmtN(n) }), t('{n} сервера', { n: fmtN(n) }), t('{n} серверов', { n: fmtN(n) }))

const FEED_SORTS = (): [FeedSort, string][] => [
  ['rating', t('По рейтингу')],
  ['online', t('По онлайну')],
  ['votes', t('По голосам')],
  ['new', t('Новые')],
]

/** Серверы одного режима — лента рейтинга по его тегу: выбрал — играешь. */
function ModePage({
  def,
  stats,
  current,
  onPick,
}: {
  def: ServerModeDef
  stats: ModeStats | null | undefined
  current: LobbyMode | null
  onPick: (s: SnapshotServer) => void
}) {
  const t = useT()
  // Картинка — та же, что у плитки режима: свет в цвете режима и сцена из блоков.
  const art = useMemo(() => {
    // Набор пиксельных значков — тот же, что у плитки; кода нет — сцена из блоков.
    const set = modeIcon(def.cat)
    if (set?.rig) return { color: set.color, bg: set.bg, icon: { url: set.rig.url, w: set.rig.w, h: set.rig.h }, k: 230 / set.rig.h, set: true, rig: true }
    if (set) return { color: set.color, bg: set.bg, icon: { url: set.icon, w: 16, h: 16 }, k: 10, set: true, rig: false }
    const color = modeLook(def.cat).color
    const icon = modeScene(def.cat)
    const k = Math.max(1, Math.floor(Math.min(200 / icon.w, 200 / icon.h) * 2) / 2)
    return { color, bg: modeBackground(color, 480), icon, k, set: false, rig: false }
  }, [def.cat])
  // Поиск по серверам режима: запрос уходит в рейтинг через паузу в наборе.
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<FeedSort>('rating')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(q.trim().length >= 2 ? q.trim() : ''), 300)
    return () => window.clearTimeout(t)
  }, [q])
  // Аналитика поиска внутри режима: длина запроса и число найденных, без текста.
  const [found, setFound] = useState<{ search: string; total: number } | null>(null)
  useEffect(() => {
    if (!search || !found || found.search !== search) return
    const t = window.setTimeout(
      () => track('catalog_search', { section: 'mode', mode: def.cat, ...searchQ(search), len: search.length, results: found.total }),
      800,
    )
    return () => window.clearTimeout(t)
  }, [search, found])
  return (
    <div className="ph-mode" data-mode={def.cat} data-section="mode">
      <header className="ph-mode-hero">
        <span className="ph-mode-bg" style={{ '--mode-c': art.color } as CSSProperties}>
          <span className={'ph-mode-art' + (art.set ? ' is-set' : '') + (art.rig ? ' is-rig' : '')} style={{ backgroundImage: 'url(' + art.bg + ')' }}>
            <img src={art.icon.url} style={{ width: art.icon.w * art.k, height: art.icon.h * art.k }} alt="" draggable={false} />
          </span>
        </span>
        <div className="ph-mode-title">
          <h1>{def.title}</h1>
          {stats ? (
            <span className="ph-mode-meta">
              <Players n={stats.online} /> {t('играют')} · {servers(stats.total)}
            </span>
          ) : null}
        </div>
      </header>
      <div className="ph-mode-tools">
        <label className="input hs-field ph-mode-find">
          <Icon id="i-search" />
          <input value={q} placeholder={t('Имя или адрес сервера')} maxLength={60} onChange={(e) => setQ(e.target.value)} />
          {q ? (
            <button type="button" className="hs-clear" aria-label={t('Очистить')} data-track="search_clear" onClick={() => setQ('')}>
              <Icon id="i-x" />
            </button>
          ) : null}
        </label>
        <div className="segs mr-sort ph-mode-sort" role="group" aria-label={t('Сортировка серверов')}>
          {FEED_SORTS().map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={'seg' + (sort === id ? ' on' : '')}
              aria-pressed={sort === id}
              data-track={'mode_sort_' + id}
              onClick={() => setSort(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ServerFeed
        category={def.cat}
        search={search}
        sort={sort}
        onFirstPage={(total, s) => setFound({ search: s, total })}
        className="ph-st-grid"
        skeleton={() => <ServerTileSkel />}
        render={(s, i) => <ServerTile s={s} pos={i} on={sameMode(current, serverMode(s))} src="mode" onPlay={onPick} />}
      />
    </div>
  )
}

/**
 * «Серверы» в каталоге — мониторинг Millida целиком (владелец 24.09.2026, 18:29), с 10.10.2026
 * витриной, а не таблицей («покрасивее сделай»): сверху — сколько людей играют и режимы
 * чипами (выживание, анархия, мини-игры…), сортировка; ниже — карточки серверов: баннер,
 * значок, название, онлайн, одна строка о сервере, версии, лицензия, адрес с копированием
 * и «Играть».
 */
function AllServers({ current, onPick }: { current: LobbyMode | null; onPick: (s: SnapshotServer) => void }) {
  const t = useT()
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<FeedSort>('rating')
  const [cat, setCat] = useState<string | null>(null)
  const [modes, setModes] = useState<LiveMode[] | null>(null)
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(q.trim().length >= 2 ? q.trim() : ''), 300)
    return () => window.clearTimeout(t)
  }, [q])
  useEffect(() => {
    let alive = true
    void loadLiveModes().then((l) => alive && setModes(l))
    return () => {
      alive = false
    }
  }, [])
  const chips = (modes || []).slice(0, 14)
  return (
    <div className="ph-mode ph-allsrv srv2" data-section="servers">
      {/* Раздел уже выделен в списке слева: заголовок — для чтеца, всё управление — одной строкой, как у «Модов». */}
      <h1 className="mr-h1 vh">{t('Серверы Minecraft')}</h1>
      <div className="srv2-tools">
        <label className="input hs-field ph-mode-find srv2-find">
          <Icon id="i-search" />
          <input value={q} placeholder={t('Имя или адрес сервера')} maxLength={60} onChange={(e) => setQ(e.target.value)} />
          {q ? (
            <button type="button" className="hs-clear" aria-label={t('Очистить')} onClick={() => setQ('')}>
              <Icon id="i-x" />
            </button>
          ) : null}
        </label>
        <div className="segs mr-sort srv2-sort" role="group" aria-label={t('Сортировка серверов')}>
          {FEED_SORTS().filter(([id]) => id !== 'votes').map(([id, label]) => (
            <button key={id} type="button" className={'seg' + (sort === id ? ' on' : '')} aria-pressed={sort === id} data-track={'servers_sort_' + id} onClick={() => setSort(id)}>
              {label}
            </button>
          ))}
        </div>
        <span className="srv2-own">
          <button className="btn sm secondary" data-sound="open" data-track="rating_add_server" onClick={() => openExt(RATING_ADD_URL)}>
            <Icon id="i-plus" /> {t('Добавить')}
          </button>
          <button className="btn sm primary" data-sound="open" data-track="rating_boost_server" onClick={() => openExt(RATING_BOOST_URL)}>
            <Icon id="i-zap" /> {t('Раскрутить')}
          </button>
        </span>
      </div>
      <nav className="srv2-modes" aria-label={t('Режимы')}>
        <button type="button" className={'srv2-mode' + (cat === null ? ' on' : '')} data-track="servers_mode_all" onClick={() => setCat(null)}>
          <span className="srv2-mode-ic is-all">
            <Icon id="i-grid" />
          </span>
          <span className="srv2-mode-t">{t('Все')}</span>
        </button>
        {modes === null
          ? Array.from({ length: 8 }, (_, i) => <span key={i} className="srv2-mode skel" aria-hidden="true" />)
          : chips.map((m) => {
              const art = modeIcon(m.def.cat)
              return (
                <button
                  key={m.def.cat}
                  type="button"
                  className={'srv2-mode' + (cat === m.def.cat ? ' on' : '')}
                  style={{ '--mode-c': art?.color || m.def.color } as CSSProperties}
                  data-track="servers_mode"
                  data-id={m.def.cat}
                  onClick={() => setCat(cat === m.def.cat ? null : m.def.cat)}
                >
                  <span className="srv2-mode-ic">
                    <img src={art ? art.icon : blockArt(m.def.block)} alt="" draggable={false} />
                  </span>
                  <span className="srv2-mode-t">{m.def.title}</span>
                  {m.stats.online ? <span className="srv2-mode-n">{fmtN(m.stats.online)}</span> : null}
                </button>
              )
            })}
      </nav>
      <ServerFeed
        category={cat || undefined}
        search={search}
        sort={sort}
        className="ph-st-grid"
        skeleton={() => <ServerTileSkel />}
        render={(s, i) => <ServerTile s={s} pos={i} on={sameMode(current, serverMode(s))} src="catalog_servers" onPlay={onPick} />}
      />
    </div>
  )
}

const isArcania = (p: HubPack) => /arcania/i.test(p.slug || p.title)

const HubOmni = lazy(() => import('../components/playhub/HubOmni'))
const HubServerTiles = lazy(() => import('../components/playhub/HubServerTiles'))
const HubMapsFeed = lazy(() => import('../components/playhub/HubMapsFeed'))
const BedrockPanel = lazy(() => import('../components/playhub/BedrockPanel').then((m) => ({ default: m.BedrockPanel })))

export function PlayHub({ on }: { on?: boolean }) {
  const t = useT()
  const arc2 = useArcania2Live()
  const partners = useMarketOffers('partners')
  const current = useLobby((s) => s.picked)
  const anarchy = useAnarchy()
  const pick = useLobby((s) => s.pick)
  const premium = useLobby((s) => s.premium)
  const loadLobby = useLobby((s) => s.load)
  const profiles = useProfiles((s) => s.profiles)

  const [modes, setModes] = useState<LiveMode[] | null>(null)
  const [ownOnline, setOwnOnline] = useState<number | null>(null)
  const [anarchyOnline, setAnarchyOnline] = useState<number | null>(null)
  const [packs, setPacks] = useState<MillidaPack[] | null>(null)
  const [mrPacks, setMrPacks] = useState<HubPack[] | null>(null)
  /** Режимы: 7 плиток, «Остальные» раскрывает остальные на месте. */
  const [allModes, setAllModes] = useState(false)
  // «Рекомендации»: две строки, по «Показать все» — вся лента на месте.
  const [recsAll, setRecsAll] = useState(false)
  const lobbyLoaded = useLobby((s) => s.loadedFor !== null)
  const [openCat, setOpenCat] = useState<string | null>(null)
  /** Сборка на своей странице. */
  const [pageId, setPageId] = useState<string | null>(null)
  const [packServer, setPackServer] = useState<SnapshotServer | null>(null)
  /** Страница «Все сборки» (полный каталог) поверх хаба. */
  const all = useHubTab((s) => s.all)
  const setAll = useHubTab((s) => s.setAll)
  const section = useHubTab((s) => s.section)
  const edition = useEdition((s) => s.edition)
  const setEdition = useEdition((s) => s.set)
  // Ушли с экрана — следующий заход снова сверху. Layout-эффект: его
  // очистка идёт раньше, чем `Mods` при переходе `setScreen('mods')` успеет
  // выставить вкладку, — обычный useEffect затирал бы её.
  // Экран при этом не снимается, а прячется (motion/Keep): открытое в нём закрываем сами.
  useLayoutEffect(
    () => () => {
      useHubTab.getState().reset()
      setPageId(null)
      setOpenCat(null)
      setRecsAll(false)
      setAllModes(false)
    },
    [],
  )
  const mine = useMyBuilds(profiles)
  const [paneRef, cols] = useGridCols<HTMLDivElement>(176)
  const locale = useLocale()
  /** «Повторить» у блока, которому прод не ответил. */
  const [tick, setTick] = useState(0)
  const retry = () => {
    setPacks(null)
    setMrPacks(null)
    setModes(null)
    setTick((t) => t + 1)
  }

  // Сборкам из каталога без значка — их родной значок (один раз, в саму сборку).
  useEffect(() => {
    if (profiles.length) void backfillPackIcons(profiles)
  }, [profiles])

  useEffect(() => {
    void loadLobby()
    let alive = true
    // Прошлый ответ с диска — сразу (полки не стоят скелетонами, пока сеть думает),
    // свежий — как придёт. Пустой ответ (сбой) диск не перетирает.
    const swr = <T,>(key: string, load: Promise<T[] | null>, put: (f: (old: T[] | null) => T[] | null) => void) => {
      void diskGet<T[]>('hub:' + key).then((r) => alive && r && r.value.length && put((old) => old ?? r.value))
      void load.then((l) => {
        if (l && l.length) diskSet('hub:' + key, l)
        if (alive) put((old) => (l && l.length) || !old ? l : old)
      })
    }
    swr<MillidaPack>(langKey('packs'), loadCatalogPacks(), setPacks)
    swr<HubPack>('mr-packs', loadModrinthPacks(), setMrPacks)
    swr<LiveMode>('modes', loadLiveModes(), setModes)
    void loadOwnOnline().then((n) => alive && setOwnOnline(n))
    void loadAnarchyOnline().then((n) => alive && setAnarchyOnline(n))
    return () => {
      alive = false
    }
  }, [tick, locale])

  const top0 = () => document.getElementById('s-playhub')?.scrollIntoView({ block: 'start' })

  /*
   * Прокрутка при смене страницы сборки (владелец 12.10.2026: «другие сборки открываются
   * не сверху, а снизу»). Область прокрутки одна на все экраны, и без этого новая страница
   * наследовала место, докуда долистали прошлую. Открыли сборку (из хаба, каталога,
   * «Ещё от…») — сверху. Вернулись «Назад» в хаб — туда, где были до неё; в каталог —
   * сверху, а его лента сама вернёт своё место (backTop в SiteCatalog).
   */
  const hubY = useRef(0)
  const shownPage = useRef(false)
  const rememberHub = () => {
    if (shownPage.current) return
    const c = document.querySelector('.content')
    hubY.current = c ? c.scrollTop : 0
  }

  // Подстраница открыта — верхняя «← Лобби» становится «← Назад» (правка
  // владельца 22:38), своих кнопок «Назад» на подстраницах больше нет.
  const setBack = useTopBar((st) => st.setBack)
  const setBare = useTopBar((st) => st.setBare)
  // Серверы режима — страница мониторинга: наверху только «← Назад», без
  // вкладок «Библиотека | Ресурсы» (владелец 27.09.2026).
  useEffect(() => {
    setBare(on !== false && !!openCat)
    return () => setBare(false)
  }, [on, openCat])
  useEffect(() => {
    // «Каталог Millida» — вкладка переключателя, а не подстраница: наверху
    // остаётся «Лобби» (владелец 24.09.2026, 16:52).
    if (on === false || !(openCat || pageId)) {
      setBack(null)
      return
    }
    setBack(() => {
      if (openCat) setOpenCat(null)
      else if (pageId) setPageId(null)
    })
    return () => setBack(null)
  }, [on, openCat, pageId])

  /** «Играть» на этом экране — сразу запуск, как и ждёт человек от этой кнопки. */
  const launch = (m: LobbyMode) => {
    const target = targetsOwnServer(m) ? ownMode : m
    pick(target)
    setScreen('play')
    void playMode(target, profiles)
  }

  // Платная сборка каталога и она же в премиуме — одна карточка, Arcania первой.
  const premiumPacks = useMemo<HubPack[]>(() => {
    const seen = new Set<string>()
    const out: HubPack[] = []
    for (const p of premium) {
      seen.add(p.slug || p.id)
      out.push({ ...p, premium: true, origin: 'millida' })
    }
    for (const c of packs || [])
      if (c.accessRequired && !seen.has(c.slug)) out.push({ ...packFromCatalog(c), premium: true, origin: 'millida' })
    const listed = withoutArcaniaLegacy(out, arc2)
    return [...listed.filter(isArcania), ...listed.filter((p) => !isArcania(p))]
  }, [premium, packs, arc2])

  // Наши сборки каталога Millida целиком плюс реальный каталог Modrinth.
  const catalogPacks = useMemo<HubPack[]>(() => {
    const ours = (packs || [])
      .filter((c) => !c.accessRequired)
      .map((c): HubPack => ({ ...packFromCatalog(c), premium: false, origin: 'millida', preview: !!c.preview }))
    return [...ours, ...(mrPacks || [])]
  }, [packs, mrPacks])

  const prisonPack = packs === null ? undefined : catalogPacks.find((p) => p.slug === PRISON_SLUG) || null
  const pixelmonPack = catalogPacks.find((p) => p.slug === PIXELMON_SLUG) || null
  const featured = featuredSpot(prisonPack)

  const obPack = catalogPacks.find((p) => p.slug === ONEBLOCK_PACK) || premiumPacks.find((p) => p.slug === ONEBLOCK_PACK) || null
  const ownMode = obPack ? premiumMode(obPack) : ownServerMode()

  // Витрина раздела «Сборки» каталога: Arcania первой, дальше все сборки —
  // платные и бесплатные вперемешку, от самых скачиваемых. Без переключателей
  // «Платные/Сливы» — они режут конверсию (владелец 24.09, 11:28).
  const allPacks = useMemo<HubPack[]>(() => {
    const dl = new Map((packs || []).map((c) => [c.slug, c.downloads] as const))
    const paid = premiumPacks.map((p) => (p.downloads == null && p.slug && dl.has(p.slug) ? { ...p, downloads: dl.get(p.slug) ?? null } : p))
    const rest = [...paid, ...catalogPacks].sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
    const arc = rest.find(isArcania)
    return arc ? [arc, ...rest.filter((p) => p !== arc)] : rest
  }, [premiumPacks, catalogPacks, packs])

  const page: HubPack | null = pageId
    ? premiumPacks.find((p) => p.id === pageId) || catalogPacks.find((p) => p.id === pageId) || null
    : null

  // Обычная страница сборки встаёт поверх окна, лента под ней не меняется; промо (Arcania) — на месте ленты.
  const inPlace = !!page && isPromoPage(page.slug || '', arc2)
  useLayoutEffect(() => {
    if (shownPage.current === inPlace) return
    shownPage.current = inPlace
    const c = document.querySelector('.content')
    if (c) c.scrollTop = inPlace || all ? 0 : hubY.current
  }, [inPlace])

  useEffect(() => {
    setPackServer(null)
    if (!page) return
    let alive = true
    void loadPackServer(page.title).then((s) => alive && setPackServer(s))
    return () => {
      alive = false
    }
  }, [page && page.id])

  const own = OWN_SERVER
  const shelfModes = useMemo(
    () => withPrison(shelfOrder(modes || []), prisonPack ? { def: { cat: PRISON_SLUG }, pack: prisonPack } : null),
    [modes, prisonPack],
  )
  const omni = (
    <Suspense fallback={null}>
      <HubOmni
        on={!!on}
        onCatalog={(q, kind) => openSection(kind || 'modpack', q)}
        onItem={(section, card) => {
          if (section === 'modpacks' && openPackSlug(card.slug)) return
          noteVisitSection(section)
          openSection(sectionBySlug(section).kind)
          requestAnimationFrame(() => openItem({ kind: 'card', section, card }))
        }}
      />
    </Suspense>
  )
  const wrap = (child: ReactNode) => (
    <section className={'screen playhub' + (on ? ' on' : '')} id="s-playhub">
      {child}
      {omni}
    </section>
  )

  const openMode = openCat ? (modes || []).find((m) => m.def.cat === openCat) || null : null
  // Пришли из «Рекомендуем» в лобби: сборка — её страница, режим — его
  // серверы; «Назад» ведёт на главную хаба.
  const hubTarget = useLobby((s) => s.hubTarget)
  useEffect(() => {
    if (!hubTarget) return
    if (hubTarget.mode) {
      setAll(false)
      setOpenCat(hubTarget.mode)
      track('mode_open', { mode: hubTarget.mode, source: 'recommend' })
      useLobby.setState({ hubTarget: null })
    } else if (hubTarget.pack) {
      // Со страницы сборки на другую — «Назад» должен вернуть туда же, откуда пришли (каталог).
      if (!hubTarget.stay) setAll(false)
      const p = allPacks.find((x) => x.slug === hubTarget.pack)
      if (!p) return
      rememberHub()
      setPageId(p.id)
      useLobby.setState({ hubTarget: null })
    }
  }, [hubTarget, allPacks])
  useEffect(() => {
    if (section && edition === 'bedrock') setEdition('java')
  }, [section, edition])
  // Вход снаружи к разделу (openHubTab('modes'), openHubTab('builds')) — прокрутка к нему.
  useEffect(() => {
    if (!section || all || openCat || pageId || edition === 'bedrock') return
    // «Мой сервер» и «Arcania Labs» теперь карточки «Для тебя».
    const id = section === 'server' || section === 'try' ? 'foryou' : section
    requestAnimationFrame(() => document.getElementById('hub-sec-' + id)?.scrollIntoView({ block: 'start' }))
    useHubTab.setState({ section: null })
  }, [section, all, openCat, pageId, edition])

  // Страница сборки каталога, режим, Bedrock: сцены на экране нет — арт под ними в тени. У каталога сцена своя (SiteCatalog).
  useListShade('playhub', !!openCat || inPlace || edition === 'bedrock')
  // Режим из лобби, а режимы ещё грузятся — заглушка, а не мелькание «Каталога».
  if (openCat && modes === null) return wrap(<HeroSkel />)
  if (openMode)
    return wrap(
      <ModePage
        def={openMode.def}
        stats={openMode.stats}
        current={current}
        onPick={(s) => launch(serverMode(s))}
      />,
    )

  // Страница сборки ложится рядом с хабом, а хаб под ней прячется, но не снимается: «Назад» складывает её в ту же
  // плитку на том же месте прокрутки и ничего не рисует заново.
  const under = (child: ReactNode) =>
    wrap(
      <>
        {page ? (
          <PackPage
            key={page.id}
            pack={page}
            server={packServer}
            onBack={() => setPageId(null)}
            onPlay={(build) => launch(page.origin === 'millida' ? premiumMode(page) : { kind: 'build', name: build })}
            onPlayBuild={(build) => launch({ kind: 'build', name: build })}
            onServer={(s) => launch(serverMode(s))}
          />
        ) : null}
        <Under key="under" off={inPlace}>
          {child}
        </Under>
      </>,
    )


  const openPack = (p: HubPack) => {
    const open = () => {
      rememberHub()
      setPageId(p.id)
    }
    if (isArcania2(p.slug || p.id, arc2)) enterArcania(open)
    else open()
  }
  const pickMode = (cat: string, source: 'hub' | 'search' | 'foryou' = 'hub') => {
    track('mode_open', { mode: cat, source })
    if (partners && cat === ANARCHY.mode) {
      launch(anarchyMode())
      return
    }
    if (partners && modeAction(cat) === 'launch') {
      launch(ownMode)
      return
    }
    setOpenCat(cat)
    top0()
  }

  const modeTile = (m: LiveMode, i: number) => (
    <ModeTile
      key={m.def.cat}
      cat={m.def.cat}
      title={m.def.title}
      online={m.def.cat === own.mode ? ownOnline ?? 0 : m.stats.online}
      index={i}
      on={
        m.def.cat === own.mode
          ? targetsOwnServer(current)
          : current && current.kind === 'server'
            ? m.stats.slugs.includes(current.slug)
            : false
      }
      onClick={() => pickMode(m.def.cat)}
    />
  )

  // Онлайн OneBlock — для карточки «Для тебя» (сейчас скрыта до релиза).
  const obOnline = ownOnline
  // «Для тебя»: Arcania — вторая карточка, бесплатные сборки Millida от
  // самых популярных — в ротацию.
  const arcaniaPack = premiumPacks.find((p) => (p.slug || p.id) === (arc2 ? ARCANIA2_SLUG : ARCANIA_SLUG)) || premiumPacks.find(isArcania) || premiumPacks[0] || null
  const lastBuild = (current && current.kind === 'build' ? mine.find((p) => p.name === current.name) : null) || mine[0] || null
  const myOrder = lastBuild ? [lastBuild, ...mine.filter((p) => p !== lastBuild)] : mine
  // Сборок нет: на сцене то же, что в лобби, а без выбора — свежая версия.
  const firstMode: LobbyMode = current && current.kind !== 'build' ? current : { kind: 'version', version: NEWEST }
  const firstStage: StageItem = {
    title: firstMode.kind === 'version' ? 'Minecraft ' + firstMode.version : firstMode.kind === 'premium' ? firstMode.title : firstMode.name,
    scene: stageScene(firstMode),
    play: { label: t('Играть'), run: () => launch(firstMode), track: 'play' },
  }
  // Два ряда по шесть; больше — «Ещё N».
  const premiumWait = !lobbyLoaded || packs === null
  const freeOurs = catalogPacks
    .filter((p) => p.origin === 'millida')
    .sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
  // Лента «Рекомендуем» в четыре ряда: сначала сборки Millida, дальше Modrinth.
  const forYouPacks = [...freeOurs, ...catalogPacks.filter((p) => p.origin !== 'millida')]

  // «Сборки»: одна строка самых популярных (6 на 1200, 4 на 900 — лишние
  // прячет CSS), «Все» в шапке — полный каталог. Arcania из «Для тебя»
  // второй раз не ставим.
  /** Раздел каталога целиком — страница раздела, как на millida.net. */
  const openSection = (kind: string, mq = '') => {
    noteVisitKind(kind)
    useMods.getState().set({ modTab: kind, mq, fCats: [], fCat: ALL_CATEGORIES, fVer: ANY_VERSION, fLoader: ANY_LOADER, count: '' })
    useHubTab.setState((st) => ({ seq: st.seq + 1 }))
    setAll(true)
    top0()
  }
  // Свои серверы — такими же плитками, как жанры, и вместо своего жанра (08.10.2026):
  // есть наша Анархия — плитки «Анархия» нет; OneBlock, Тюрьма (PrisonRPG) — так же.
  const ownSlides = !partners ? [] : heroSlides({
    prison: prisonPack || null,
    pixelmon: pixelmonPack,
    oneblock: obPack,
    anarchyOnline,
    oneblockOnline: obOnline,
    anarchyName: anarchy.name,
    anarchyLine: anarchy.tagline,
    onAnarchy: () => pickMode(ANARCHY.mode, 'hub'),
    onOneBlock: () => pickMode(own.mode, 'hub'),
    onPack: openPack,
  })
  // ONEBLOCK is the partner server's own genre code: its tile counts and starts that server, so no market lists it as a genre.
  const replaced = new Set([ANARCHY.mode, own.mode, 'ONEBLOCK', ...(partners ? ['ANARCHY', ...(prisonPack ? ['PRISON'] : [])] : [])])
  const gridModes = shelfModes.filter((m) => !('pack' in m) && !replaced.has(m.def.cat))
  // Два ряда по шесть: 11 жанров и «Остальные».
  const MODES_FOLD = 10 - ownSlides.length
  const shownModes = allModes ? gridModes : gridModes.slice(0, MODES_FOLD)

  const modesPane = (
    <div className="ph-row ph-mts" data-section="modes">
      {modes === null || prisonPack === undefined ? (
        <CardSkel n={10} />
      ) : shelfModes.length ? (
        <>
          {ownSlides.map((sl, i) => (
            <OwnModeTile key={sl.key} slide={sl} index={i} />
          ))}
          {shownModes.map((m, i) =>
            'pack' in m ? <PrisonTile key={PRISON_SLUG} cell index={i} pack={m.pack} onClick={() => openPack(m.pack)} /> : modeTile(m, i),
          )}
          {gridModes.length > MODES_FOLD ? (
            <button
              className="ph-card ph-mt ph-mt-all"
              data-sound="nav"
              data-track={allModes ? 'modes_less' : 'modes_more'}
              aria-expanded={allModes}
              onClick={() => setAllModes((v) => !v)}
            >
              <span className="ph-mt-all-ic">
                <Icon id={allModes ? 'i-chev-u' : 'i-grid'} />
              </span>
              <span className="ph-mt-foot">
                <b>{allModes ? t('Свернуть') : t('Остальные')}</b>
                {allModes ? null : <span className="ph-mt-on">{plural(gridModes.length - MODES_FOLD, t('{n} режим', { n: gridModes.length - MODES_FOLD }), t('{n} режима', { n: gridModes.length - MODES_FOLD }), t('{n} режимов', { n: gridModes.length - MODES_FOLD }))}</span>}
              </span>
            </button>
          ) : null}
        </>
      ) : (
        <LoadFail shape="section" retryKey="hub" track="retry" onRetry={retry} />
      )}
    </div>
  )

  // Ряд — компонент кита v8: заголовок и «Показать все» справа.
  type More = { track: string; onAll: () => void }
  const head = (id: HubSection, title: string | null, body: ReactNode, more?: (More & { expanded?: boolean; label?: string }) | null) => (
    <Section key={id} id={'hub-sec-' + id} className="hub-sec" title={title ?? undefined} onAll={more?.onAll} track={more?.track} expanded={more?.expanded} allLabel={more?.label}>
      {body}
    </Section>
  )
  const showAll = (track: string, onAll: () => void): More => ({ track, onAll })

  // Страница «Все сборки»: полный каталог — поиск, фильтры, моды, карты.
  // Своя сборка каталога (MCSborki, Arcania) — её страница хаба с «Играть».
  // Карточка своей сборки в каталоге греет её страницу (packPrefetch) — открытие без «прыжка».
  setPackPrefetcher((slug) => {
    const p = allPacks.find((x) => x.slug === slug)
    if (!p) return false
    if (p.origin === 'millida') prefetchPackPage(p.slug || slug, p.source === 'premium' ? p.id : null)
    return true
  })
  const openPackSlug = (slug: string): boolean => {
    const p = allPacks.find((x) => x.slug === slug)
    if (p) openPack(p)
    return !!p
  }
  // Переключатель «Во что играем | Каталог Millida» (владелец 24.09.2026,
  // 16:20): во второй вкладке — весь каталог как на millida.net.
  if (all)
    return under(
      <>
        <CatalogPane
          onOpenPack={openPackSlug}
          servers={<AllServers current={current} onPick={(x) => launch(serverMode(x))} />}
        />
      </>,
    )

  const editionSwitch = BEDROCK_PLATFORM ? (
    <div className="segs" role="group" aria-label={t('Издание Minecraft')}>
      {(['java', 'bedrock'] as const).map((e) => (
        <button key={e} className={'seg' + (edition === e ? ' on' : '')} aria-pressed={edition === e} data-sound="nav" data-track={'edition_' + e} onClick={() => setEdition(e)}>
          {e === 'java' ? 'Java' : 'Bedrock'}
        </button>
      ))}
    </div>
  ) : null

  if (edition === 'bedrock')
    return under(
      <div className="hub-pane" ref={paneRef}>
        {editionSwitch}
        <Suspense fallback={<HeroSkel />}>
          <BedrockPanel on={!!on} />
        </Suspense>
      </div>,
    )

  return under(
    <div className="hub-pane has-stage" ref={paneRef}>
      {editionSwitch}
      <HubStage on={!!on && !page} home={lastBuild ? 'build:' + lastBuild.name : null} empty={firstStage} />
      {/* Первый экран (владелец 30.09.2026), как на millida.net/katalog: поле,
          крупная «Найти». Текст поля — запрос каталога. */}
      {/* 1. Свои сборки обычными карточками с обложкой; нет сборок — полка
          версий Minecraft, как было. */}
      {/* 1. «Мои сборки» — TileShelf кита v8: «+ Создать» первой, две строки, «Показать все» появляется, когда не влезло. */}
      <TileShelf
        title={t('Мои сборки')}
        min={176}
        data="my_builds"
        attrs={{ 'data-src': 'hub_card', 'data-private': '' }}
        track="builds_all"
        onAll={() => setScreen('builds')}
        leadN={3}
        lead={
          <>
            <Tile
              add
              title={t('Создать')}
              sub={t('Новая сборка')}
              track="new_build"
              onClick={() => openModal('nbModal')}
            />
            <TakeAllCard have={profiles.map((x) => x.name)} tile />
            <MyServersTile />
            <OwnServerTile />
          </>
        }
        items={myOrder.map((p, i) => (
          <MyBuildCard
            key={p.name}
            p={p}
            pos={i}
            on={!!current && current.kind === 'build' && current.name === p.name}
            onPick={() => openBuildSettings(p.name, 'content')}
            onPlay={() => launch({ kind: 'build', name: p.name })}
          />
        ))}
      />
      {mine.length ? null : <VersionsView />}
      {/* 3. Рекомендуем: хостинг, эксклюзивы, OneBlock, дальше лента в четыре ряда. */}
      {head(
        'foryou',
        t('Рекомендации'),
        <ForYou
          bare
          on={!!on}
          arcania={arcaniaPack}
          exclusives={premiumPacks}
          premiumWait={premiumWait}
          packs={forYouPacks}
          oneblockOnline={obOnline}
          anarchyOnline={anarchyOnline}
          featured={featured}
          partners={partners}
          oneblock={!!obPack}
          expanded={recsAll}
          onPlay={launch}
          onPack={openPack}
          onMode={(cat) => pickMode(cat, 'foryou')}
          onMap={(name) => openSection('world', name)}
          onItem={(section, card) => {
            noteVisitSection(section)
            openSection(sectionBySlug(section).kind)
            requestAnimationFrame(() => openItem({ kind: 'card', section, card }))
          }}
        />,
        { ...showAll('foryou_more', () => setRecsAll((v) => !v)), expanded: recsAll, label: recsAll ? t('Свернуть') : t('Показать все') },
      )}
      {/* Каталог — своя вкладка «Каталог» (владелец 16.12.2026, 99.0.5): здесь только своё, серверы и карты. */}
      {/* Между рекомендациями и серверами — свой сервер с ценой тарифа (владелец 16.12.2026: «залипаешь → поиграть с друзьями → хостинг»). */}
      <HostPromo />
      {/* «Серверы» — одной полосой под «Рекомендациями» (владелец 15.12 22:03): квадратные плитки рейтинга, «Играть» в один клик. */}
      {head(
        'servers',
        t('Серверы'),
        <Suspense fallback={<div className="hub-grid sv-grid" aria-hidden="true" />}>
          <HubServerTiles on={!!on} cols={cols} />
        </Suspense>,
        showAll('hub_all_servers', () => setScreen('servers')),
      )}
      {/* Карты по темам: «с друзьями», PvP, мини-игры… — у карт на компанию «Играть с друзьями» сразу в мастер сервера. */}
      <MapThemeRows onOpenPack={openPackSlug} />
      {/* Плитки режимов с экрана убраны (24.11.2026): наши серверы — в «Рекомендациях», остальные — строками в «Серверах». Код режимов и страницы входа живут: ModePage, pickMode. */}
      {SHOW_MODES ? head('modes', t('Режимы'), modesPane) : null}
      {/* Полка «Сборки» убрана: каталог — во вкладке «Ресурсы» (17:31). */}
      {/* «Карты на прохождение» — бесконечная лента вниз (владелец 15.12.2026). «Играть вдвоём» живёт в лобби: плитка «Играть с друзьями». */}
      {head(
        'maps',
        t('Карты на прохождение'),
        <Suspense fallback={null}>
          <HubMapsFeed
            on={!!on}
            onItem={(section, card) => {
              noteVisitSection(section)
              openSection(sectionBySlug(section).kind)
              requestAnimationFrame(() => openItem({ kind: 'card', section, card }))
            }}
          />
        </Suspense>,
        showAll('maps_all', () => openSection('world')),
      )}
      {/* «Зайти на сервер» и «Недавние» убраны из библиотеки (17:50). */}
    </div>,
  )
}
