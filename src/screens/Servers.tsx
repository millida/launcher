import type { CSSProperties } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { PageHeader } from '../components/v8/PageHeader'
import { TileGrid, TileShelf } from '../components/v8/TileGrid'
import { Skeleton } from '../components/v8/Skeleton'
import { EmptyState } from '../components/v8/EmptyState'
import { onlineOf } from '../components/playhub/HubServerTiles'
import { blockArt, modeTitle } from '../components/playhub/data'
import { blockFor } from '../components/catalog/itemView'
import { searchTerm } from '../components/playhub/data'
import { searchQ } from '../lib/searchQuery'
import { track } from '../lib/telemetry'
import { fmtN } from '../lib/format'
import { versionRange } from '../components/ServerRow'
import '../styles/18-v8-servers.css'
import '../styles/18b-servers-v2.css'
import '../styles/18c-servers-v3.css'
import '../styles/18d-servers-one.css'
import './servers-stage.css'
import { Icon } from '../components/Icon'
import { api, openExt } from '../lib/api'
import { quickJoin } from '../lib/joinServer'
import { joinAddr } from '../lib/ownServer'
import { packSlugOf, sitePath, type RemoteJoinServer } from '../lib/remoteUiRules'
import type { SnapshotServer } from '../lib/snapshot'
import { serverMode, useLobby } from '../state/lobbyMode'
import { useTopBar } from '../state/topbar'
import { openServerDetail } from '../state/serverDetail'
import { setScreen, useUi } from '../state/ui'
import { inTime } from '../lib/deadline'
import { setEntryItem } from '../components/catalog/itemStore'
import { openCatalogHome } from '../components/playhub/hubTab'
import { useRatingFeed, type FeedSortId } from '../state/ratingFeed'
import { ServerFilters, type SrvFilterState } from '../components/servers/ServerFilters'
import { RoomsShelf } from '../components/servers/RoomsShelf'
import { SrvTile, srvKey } from '../components/servers/SrvTile'
import { HubStage } from '../stage/HubStage'
import { modeTint } from '../lib/modeTint'
import { isFav, memToCard, useServerMemory } from '../state/serverMemory'
import { catName, licenseRequired, loadCatalogVersions, useServers } from '../state/servers'
import { t, useT } from '../i18n'
import { LoadFail } from '../components/loadfail/LoadFail'
import { toRatingCard } from '../state/ratingCard'
import type { RatingServer } from '../state/servers'
import { openHosting } from '../state/hostingEntry'
import { siteUrl } from '../lib/siteUrl'

const SORTS = (): [FeedSortId, string][] => [
  ['rating', t('По рейтингу')],
  ['online', t('По онлайну')],
  ['votes', t('По голосам')],
  ['new', t('Новые')],
  ['youtube', t('По видео')],
  ['discord', t('По Discord')],
  ['name', t('По имени')],
]

export const ratingAddUrl = () => siteUrl('/rating/add')
export const ratingBoostUrl = () => 'https://millida.net/rating/boost'
const STEP = 20
/** Карточки серверов крупнее плиток библиотеки (владелец 16.12.2026): 3–4 в ряд на 1440. */
const SRV_MIN = 320
/** Плитка ряда: пять в ряд на 1200. */
const TILE_MIN = 196
/** «Рекомендуем»: столько игроков сейчас — уже не пустой сервер. */
const LIVE_MIN = 20
/** The built-in list answers from the API at once, so the site's screen gets this long to load its code. */
export const REMOTE_DEADLINE_MS = 6000

const RATING_SERVER = /^(?:\/[a-z]{2}(?:-[A-Za-z]{2})?)?\/rating\/servers\/([\w.-]+)\/?$/
const HOSTING = /^(?:\/[a-z]{2}(?:-[A-Za-z]{2})?)?\/hosting\/?$/

/** A server from the website rating joins like a row of the built-in list: the lobby remembers it, then the game starts. */
export async function joinFromRating(srv: RemoteJoinServer): Promise<void> {
  const sv: SnapshotServer = {
    rank: 0,
    name: srv.name,
    slug: srv.slug || '',
    desc: '',
    ip: srv.address,
    online: 0,
    isOnline: true,
    banner: srv.banner || undefined,
    logo: srv.logo || undefined,
    versions: srv.version ? [srv.version] : [],
    cat: '',
    motd: '',
    lic: srv.licensed ? 'LICENSE' : '',
  }
  useLobby.getState().pick(serverMode(sv))
  await quickJoin(joinAddr(sv), sv.name || t('Сервер'), !!srv.licensed, sv.versions, sv.slug || undefined).catch(() => {})
}

/** The server card opens the launcher's own card with «Играть»; if the rating does not answer, the site page opens. */
async function openRatingServer(slug: string, path: string): Promise<void> {
  try {
    openServerDetail(toRatingCard(await api<RatingServer>('/rating/servers/' + encodeURIComponent(slug)), 0))
  } catch {
    const url = sitePath(path)
    if (url) openExt(url)
  }
}

const PACK_DEADLINE_MS = 6000

/** A build found by the rating search opens on its page of the launcher's catalog; if the catalog is silent, the site page opens. */
async function openRatingPack(slug: string, path: string): Promise<void> {
  const from = useUi.getState().screen
  try {
    const { itemCard, loadItem } = await import('../components/catalog/site')
    const item = await inTime(loadItem(slug, false, true), PACK_DEADLINE_MS)
    if (useUi.getState().screen !== from) return
    setEntryItem({ kind: 'card', section: 'modpacks', card: itemCard(slug, 'modpacks', item) })
    openCatalogHome()
    setScreen('playhub')
  } catch {
    const url = sitePath(path)
    if (url && useUi.getState().screen === from) openExt(url)
  }
}

/** Страница сервера открывается на экране «Серверы»: блок библиотеки и плитки передают адрес через него. */
let startPath: string | undefined
function takeStartPath(): string | undefined {
  const p = startPath
  startPath = undefined
  return p
}

export function openServerPage(path: string): boolean {
  if (!RATING_SERVER.test(path.split(/[?#]/)[0]!)) return openRatingPath(path)
  startPath = path
  setScreen('servers')
  return true
}

export function openRatingPath(path: string): boolean {
  const route = path.split(/[?#]/)[0]!
  const server = RATING_SERVER.exec(route)
  if (server) {
    void openRatingServer(server[1]!, path)
    return true
  }
  if (HOSTING.test(route)) {
    openHosting('servers_screen')
    return true
  }
  const pack = packSlugOf(path)
  if (pack) {
    void openRatingPack(pack, path)
    return true
  }
  return false
}

/** Плашка для владельцев серверов в ленте: одна кнопка, ссылка «Добавить сервер» тише. */
function SrvPromo() {
  const t = useT()
  return (
    <section className="card svx-promo" data-section="servers" data-src="servers_promo">
      <span className="svx-promo-ic">
        <Icon id="i-trophy" />
      </span>
      <div className="svx-promo-t">
        <h2>{t('Твой сервер — в топ')}</h2>
      </div>
      <button className="svx-promo-link" data-sound="open" data-track="rating_add_server" onClick={() => openExt(ratingAddUrl())}>
        {t('Добавить сервер')}
      </button>
      <button className="btn md primary" data-sound="open" data-track="rating_boost_server" onClick={() => openExt(ratingBoostUrl())}>
        {t('Раскрутить')}
      </button>
    </section>
  )
}

/** Режимы, по которым на главной экрана собираются ряды (пустые не показываются). */
// порядок тематик — владелец 16.12 02:32: PvP, Анархия, Выживание, Мини-игры, SkyBlock, RP
const SHELF_MODES = ['PVP', 'ANARCHY', 'SURVIVAL', 'MINIGAMES', 'SKYBLOCK', 'MMORPG']

/** Быстрый вход с плитки: лобби запоминает сервер, дальше обычный вход лаунчера. Без адреса открывается карточка. */
function play(sv: SnapshotServer): void {
  if (!sv.ip) return openServerDetail(sv)
  useLobby.getState().pick(serverMode(sv))
  useServerMemory.getState().remember(sv)
  void quickJoin(joinAddr(sv), sv.name || t('Сервер'), licenseRequired(sv.lic), sv.versions).catch(() => {})
}

/**
 * Карточка сервера (владелец 16.12.2026, 99.0.5: «серверы плитками, карточки больше, режимы тегами, на наведении —
 * баннер, описание, онлайн, версия и «Играть»»). Сверху баннер сервера (нет — логотип на его цвете), логотип в углу,
 * имя и теги режимов; на наведении и фокусе — описание, онлайн, версия и кнопка «Играть». Клик — карточка сервера.
 */
function SrvCard({ sv, pos, fav, onFav, place }: { place?: boolean; sv: SnapshotServer; pos: number; fav: boolean; onFav: () => void }) {
  // Один стиль у всех (владелец 18.12 02:15): без баннеров и MOTD; волна и акцент — из цвета аватарки сервера.
  const t = useT()
  const [bad, setBad] = useState(false)
  const [acc, setAcc] = useState<{ tone: string; btn: string; ink: string } | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const wave = useRef<HTMLCanvasElement>(null)
  const ver = versionRange(sv.versions)
  const open = () => openServerDetail(sv)
  const key = (fn: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
  }
  const tint = modeTint(sv)
  const logoSrc = sv.logo && !bad ? sv.logo : undefined
  const modes = [...new Set([sv.cat, ...(sv.tags || [])].filter(Boolean).map((c) => catName()[c.toUpperCase()] || modeTitle(c)).filter(Boolean))].slice(0, 3)
  const tags = modes as string[]
  useEffect(() => {
    const cv = wave.current
    const el = card.current
    if (!cv || !el) return
    let off: (() => void) | undefined
    let dead = false
    void import('../lib/tileGlow').then((m) => {
      if (dead) return
      off = m.bindCardWave(cv, el, logoSrc, tint)
      if (logoSrc) void m.tintOf(logoSrc).then((x) => !dead && setAcc(x))
    })
    return () => {
      dead = true
      off?.()
    }
  }, [logoSrc, tint])
  const logo = logoSrc ? <img src={logoSrc} alt="" draggable={false} loading="lazy" onError={() => setBad(true)} /> : <img src={blockArt(blockFor(sv.slug || sv.name || sv.ip))} alt="" draggable={false} />
  return (
    <div
      ref={card}
      className="ph-card srv-tile svx-card svx-one"
      style={acc ? ({ '--svx-acc': acc.btn, '--svx-ink': acc.ink, '--svx-tone': acc.tone } as CSSProperties) : undefined}
      role="button"
      tabIndex={0}
      aria-label={sv.name}
      data-sound="open"
      data-track="server_open"
      data-kind="server"
      data-id={sv.slug || sv.ip || undefined}
      data-pos={pos}
      onClick={open}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && e.currentTarget.click()}
    >
      <span className="ph-card-art svx-art plain" style={{ backgroundColor: acc?.tone || tint }}>
        <canvas ref={wave} className="svx-wave" width={96} height={56} aria-hidden="true" />
        <span className="svx-biglogo">{logo}</span>
        {place && sv.rank > 0 ? <span className={'svx-place p' + (sv.rank <= 3 ? sv.rank : '')}>#{sv.rank}</span> : null}
        <span className={'svx-online' + (sv.isOnline ? '' : ' off')}>
          <i />
          {sv.isOnline ? fmtN(onlineOf(sv)) : t('офлайн')}
        </span>
      </span>
      <span
        role="button"
        tabIndex={0}
        className={'v8-tile-fav' + (fav ? ' on' : '')}
        aria-pressed={fav}
        aria-label={fav ? t('Убрать из избранного') : t('В избранное')}
        data-track={fav ? 'server_unfav' : 'server_fav'}
        onClick={(e) => {
          e.stopPropagation()
          onFav()
        }}
        onKeyDown={key(onFav)}
      >
        <Icon id="i-heart" />
      </span>
      <span className="ph-card-body svx-body">
        <b className="svx-name">{sv.name}</b>
        <span className="svx-tags">
          {tags.map((m) => (
            <span key={m} className="svx-tag">
              {m}
            </span>
          ))}
        </span>
        <span className="svx-meta">
          {ver ? <span>{ver}</span> : null}
          <span className={'svx-lic' + (sv.lic === 'LICENSE' ? ' on' : '')}>{sv.lic === 'LICENSE' ? t('Лицензия') : t('Пиратка')}</span>
          <MarketFlag market={sv.market} />
        </span>
        <span className="btn md primary svx-play1" role="button" tabIndex={-1} data-track="server_play" onClick={(e) => (e.stopPropagation(), play(sv))} onKeyDown={key(() => play(sv))}>
          <Icon id="i-play" />
          {t('Играть')}
        </span>
      </span>
    </div>
  )
}

/** Ряды главной: мелкие плитки, подробности — на сцене. Своя карточка с режимами и версией остаётся в поиске и разделах. */
function useTiles(list: SnapshotServer[], row: string, place = false) {
  const fav = useServerMemory((m) => m.fav)
  const toggleFav = useServerMemory((m) => m.toggleFav)
  return list.map((sv, i) => <SrvTile key={(sv.slug || sv.ip) + ':' + i} row={row} place={place} sv={sv} pos={i} fav={isFav(fav, sv)} onFav={() => toggleFav(sv)} onPlay={() => play(sv)} />)
}

function useCards(list: SnapshotServer[], startPos = 0, place = false) {
  const fav = useServerMemory((m) => m.fav)
  const toggleFav = useServerMemory((m) => m.toggleFav)
  return list.map((sv, i) => <SrvCard key={(sv.slug || sv.ip) + ':' + i} place={place} sv={sv} pos={startPos + i} fav={isFav(fav, sv)} onFav={() => toggleFav(sv)} />)
}

/** Ряд режима: свой запрос по категории, пустой ряд не показывается. */
function ModeShelf({ cat, on, onAll }: { cat: string; on: boolean; onAll: () => void }) {
  const feed = useRatingFeed({ sort: 'online', step: 24, on, filters: { category: cat } })
  const items = useTiles(feed.list, cat)
  const t = useT()
  if (feed.state === 'error')
    return (
      <TileShelf
        min={TILE_MIN}
        rows={1}
        title={catName()[cat] || modeTitle(cat)}
        items={[
          <button key="retry" className="ph-card fy-more svx-retry" data-sound="nav" data-track="retry" onClick={feed.retry}>
            <span className="fy-more-ic">
              <Icon id="i-restart" />
            </span>
            <b>{t('Не загрузилось')}</b>
            <span className="ph-card-meta">{t('Повторить')}</span>
          </button>,
        ]}
        onAll={() => {}}
      />
    )
  if (feed.state !== 'ok' || !feed.list.length) return null
  return <TileShelf min={TILE_MIN} rows={1} title={catName()[cat] || modeTitle(cat)} items={items} onAll={onAll} track="servers_all_mode" arrow data="servers" attrs={{ 'data-src': 'servers_mode' }} />
}

/**
 * «Серверы» v8: сверху витрина топ-серверов, ниже ряды по смыслу (твои, популярные, по режимам).
 * Любой фильтр или «Показать все» открывает весь рейтинг плитками; поиск — общая лупа (слой на весь экран).
 */
export function Servers({ on }: { on: boolean }) {
  const t = useT()
  const [sort, setSort] = useState<FeedSortId>('rating')
  const [mode, setMode] = useState('')
  const [ver, setVer] = useState('')
  const [live, setLive] = useState(false)
  const [lang, setLang] = useState<SrvFilterState['lang']>('')
  const [license, setLicense] = useState<SrvFilterState['license']>('')
  const [all, setAll] = useState(false)
  const [mine, setMine] = useState(false)
  // раздел открыт целиком («Показать все»): какой именно; пусто — главная
  const [sec, setSec] = useState('')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const fav = useServerMemory((m) => m.fav)
  const recent = useServerMemory((m) => m.recent)
  const versions = useServers((x) => x.versions)
  useEffect(() => {
    if (on) void loadCatalogVersions()
  }, [on])
  // плитки серверов на наведении — в цветах логотипа (владелец 15.12): модуль ленивый, в стартовый бюджет не входит
  useEffect(() => {
    if (!on) return
    let stop: (() => void) | undefined
    let dead = false
    void import('../lib/tileGlow').then((m) => {
      if (!dead) stop = m.attachTileGlow()
    })
    return () => {
      dead = true
      stop?.()
    }
  }, [on])

  useEffect(() => {
    const h = window.setTimeout(() => setSearch(q.trim().length >= 2 ? searchTerm(q) : ''), 250)
    return () => window.clearTimeout(h)
  }, [q])
  const filtered = !!(mode || ver || live || lang || license || sort !== 'rating' || search)
  const results = filtered || all || mine || !!sec
  const home = !results
  const resetAll = () => {
    setSort('rating')
    setMode('')
    setVer('')
    setLive(false)
    setLang('')
    setLicense('')
    setAll(false)
    setMine(false)
    setSec('')
    setQ('')
    setSearch('')
  }
  // Раздел открыт целиком: стрелка верхней полосы возвращает к рядам, а не в лобби.
  const setBack = useTopBar((s) => s.setBack)
  useEffect(() => {
    if (!on || !sec) return
    setBack(resetAll)
    return () => setBack(null)
  }, [on, sec])
  const feed = useRatingFeed({ sort, search, step: STEP, on: on && results && !mine, filters: { category: mode, version: ver, live, lang, license } })
  const pop = useRatingFeed({ sort: 'online', step: 24, on: on && home })
  const popItems = useTiles(pop.list, 'pop')
  // «Рекомендуем»: наши (OneBlock / MCRU) и продвигаемые (промо-баллы раскрутки), по рейтингу
  const rec = useRatingFeed({ sort: 'rating', step: 48, on: on && home })
  // «Рекомендуем» — строго топ рейтинга Millida: sort=rating, места 1, 2, 3…
  // и только те, где сейчас есть с кем играть (ШТАБ, 24.12.2026); номер места остаётся из рейтинга.
  const recList = rec.list.filter((x) => x.isOnline && onlineOf(x) >= LIVE_MIN).slice(0, 12)
  const recItems = useTiles(recList, 'rec', true)
  const ownList = [...fav, ...recent.filter((r) => !fav.some((f) => (f.slug || f.ip) === (r.slug || r.ip)))].map((m, i) => memToCard(m, i + 1))
  const ownItems = useCards(ownList)
  const ownTiles = useTiles(ownList, 'own')
  const feedItems = useCards(feed.list, 0, sec === 'rec')

  // Аналитика поиска: длина запроса и число найденных, без текста.
  const sent = useRef('')
  useEffect(() => {
    if (!search || feed.state !== 'ok' || sent.current === search) return
    const h = window.setTimeout(() => {
      sent.current = search
      track('catalog_search', { section: 'servers', ...searchQ(search), len: search.length, results: feed.total })
    }, 800)
    return () => window.clearTimeout(h)
  }, [search, feed.state, feed.total])

  // Страница сервера из блока библиотеки или ссылки: карточка открывается поверх списка.
  useEffect(() => {
    if (!on) return
    const p = takeStartPath()
    const m = p && RATING_SERVER.exec(p.split(/[?#]/)[0]!)
    if (m) void openRatingServer(m[1]!, p)
  }, [on])

  // Подгрузка заранее: следующая порция идёт, пока до конца списка ещё два экрана.
  const end = useRef<HTMLDivElement>(null)
  const more = useRef(feed.more)
  more.current = feed.more
  useEffect(() => {
    const el = end.current
    if (!el || !on || !feed.hasMore) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && more.current(), { rootMargin: '0px 0px 1400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [on, feed.hasMore, feed.list.length])

  const grid = (items: ReactNode[], src: string) => <TileGrid all min={SRV_MIN} data="servers" attrs={{ 'data-src': src }} items={items} />

  return (
    <section className={'screen' + (on ? ' on' : '')} id="s-servers">
      <PageHeader title={t('Серверы')} />

      <ServerFilters
        q={q}
        mode={mode}
        ver={ver}
        lang={lang}
        license={license}
        live={live}
        sort={sort}
        versions={versions}
        sorts={SORTS()}
        active={results}
        reset={resetAll}
        set={(x) => {
          setMine(false)
          if ('q' in x) setQ(x.q!)
          if ('mode' in x) setMode(x.mode!)
          if ('ver' in x) setVer(x.ver!)
          if ('lang' in x) setLang(x.lang!)
          if ('license' in x) setLicense(x.license!)
          if ('live' in x) setLive(x.live!)
          if ('sort' in x) setSort(x.sort!)
        }}
      />

      {home ? (
        pop.state === 'error' ? (
          <LoadFail shape="page" retryKey="servers" track="retry" onRetry={() => pop.retry()} />
        ) : (
          <>
            <HubStage screen="servers" on={on} home={recList[0] ? srvKey('rec', recList[0]) : rec.state !== 'loading' && pop.list[0] ? srvKey('pop', pop.list[0]) : null} />
            <div className="svs-home">
              {recItems.length || rec.state === 'loading' ? (
                <TileShelf min={TILE_MIN} rows={1} title={t('Рекомендуем')} items={recItems} loading={rec.state === 'loading'} onAll={() => (setSort('rating'), setSec('rec'))} track="servers_all_recommended" arrow data="servers" attrs={{ 'data-src': 'servers_recommended' }} />
              ) : null}
              <RoomsShelf on={on} min={TILE_MIN} />
              <TileShelf
                min={TILE_MIN}
                title={t('Популярные сейчас')}
                items={popItems}
                loading={pop.state === 'loading'}
                onAll={() => (setSort('online'), setLive(true), setSec('pop'))}
                track="servers_all_popular"
                arrow
                data="servers"
                attrs={{ 'data-src': 'servers_popular' }}
              />
              {ownTiles.length ? <TileShelf min={TILE_MIN} rows={1} title={t('Твои серверы')} items={ownTiles} onAll={() => (setMine(true), setSec('mine'))} track="servers_all_mine" arrow data="servers" attrs={{ 'data-src': 'servers_mine' }} /> : null}
              {SHELF_MODES.map((c) => (
                <ModeShelf key={c} cat={c} on={on} onAll={() => (setMode(c), setSec('mode'))} />
              ))}
              <SrvPromo />
            </div>
          </>
        )
      ) : (
        <div className="svs-list" data-scene-tint="">
          {mine ? (
            grid(ownItems, 'servers_mine')
          ) : feed.state === 'error' ? (
            <LoadFail shape="page" retryKey="servers" track="retry" onRetry={() => feed.retry()} />
          ) : feed.state === 'loading' ? (
            <div className="hub-grid v8-grid">
              <Skeleton kind="tile" n={12} />
            </div>
          ) : feed.list.length ? (
            <>
              {grid(feedItems, 'servers_screen')}
              <div ref={end} className="v8-sentinel" />
              {feed.hasMore ? (
                <div className="rt-foot">
                  <button className={'btn md secondary' + (feed.busy ? ' cat-busy' : '')} disabled={feed.busy} data-track="load_more" onClick={feed.more}>
                    {t('Показать ещё')}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState icon="i-server" title={t('Ничего не нашли')}>
              <button className="btn md primary" data-track="servers_reset" onClick={resetAll}>
                {t('Сбросить')}
              </button>
            </EmptyState>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Флаг рынка карточки (market активной карточки рейтинга). Прежние три полосы красный-белый-синий
 * у EN читались как российский флаг (18.12) — теперь EN рисуется узнаваемым мини-флагом США.
 */
function MarketFlag({ market }: { market?: string | null }) {
  const ru = market === 'RU'
  return (
    <svg className="svx-flag" viewBox="0 0 18 12" width="18" height="12" role="img" aria-label={ru ? 'RU' : 'EN'} shapeRendering="crispEdges">
      {ru ? (
        <>
          <rect width="18" height="4" fill="#fff" />
          <rect y="4" width="18" height="4" fill="#1c57a5" />
          <rect y="8" width="18" height="4" fill="#d52b1e" />
        </>
      ) : (
        <>
          <rect width="18" height="12" fill="#fff" />
          {[0, 4, 8].map((y) => (
            <rect key={y} y={y} width="18" height="2" fill="#bf0a30" />
          ))}
          <rect y="11" width="18" height="1" fill="#bf0a30" />
          <rect width="8" height="6" fill="#002868" />
        </>
      )}
    </svg>
  )
}
