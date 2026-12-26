import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { onMediaChange } from '../../lib/mediaQuery'
import { CatalogFor } from './CatalogTop'
import { CatalogSide } from './CatalogSide'
import { CatalogNotice } from './CatalogShell'
import { HorizonModsPaneLate } from '../horizon/lazy'
import { FilterBar, SiteFilters, twoSorts } from './SiteFilters'
import { keepCard, useCatalogHide } from './catalogHide'
import { librariesLast } from './similar'
import { smartQuery, type SmartResult } from './smartQuery'
import { HitRow, MapRow, RowSkeleton, SiteGalleryCard, SiteRow } from './SiteRow'
import { CatalogBanner } from './CatalogBanner'
import { CatalogStage } from './CatalogStage'
import { useListShade } from '../../stage/scenes'
import { CapesPane } from './CapesPane'
import type { MapHit } from './SiteRow'
import { SERVER_SECTIONS, SITE_SECTIONS, fmtNum, loadSkinTags, loadSkins, materials, peekHit, sectionBySlug, sectionByKind } from './site'
import { skinTagLabel, useSkinTag } from './skinTag'
import { skinName } from './SkinPage'
import type { SiteCard, SkinTile } from './site'
import { SECTION_VISUAL, siteSectionPath } from './sections'
import { PxIcon } from '../PxIcon'
import { PxArt } from '../milli/px'
import { installFromCatalog } from '../../lib/catalogInstall'
import { openExt } from '../../lib/api'
import { openModal, setScreen } from '../../state/ui'
import { openMilli } from '../../state/milli'
import { capFirst, plural } from './site'
import type { SiteSection } from './site'
import { activeFilters, setSectionScope, useServerSite, useSite } from './siteStore'
import { cfTail, mrTail, nextLoad } from './mrTail'
import { CatalogCtx, useCatalogCtx } from './target'
import { PurchasesPane } from './Purchases'
import { FavoritesPane } from './Favorites'
import { useCatalogStars } from '../../state/catalogStars'
import type { CatalogTarget } from './target'
import { host } from '../../screens/hosting/api'
import { useHubTab } from '../playhub/hubTab'
import { hasTauri } from '../../ipc/tauri'
import { listVersions } from '../../ipc/commands'
import type { Profile } from '../../ipc/commands'
import { loaderId } from '../../lib/format'
import { pickTargetName } from '../../lib/installKeys'
import { setNewBuildPreset } from '../../state/newBuild'
import { ANY_LOADER, ANY_VERSION, F_VERS, WORLD_CATS, mapsAppOnlyNotice, useMods } from '../../state/mods'
import { useProfiles } from '../../state/profiles'
import { track } from '../../lib/telemetry'
import { ItemPage } from './ItemPage'
import { Under } from '../../motion/Under'
import { dropItem, openItem, scroller, takeEntryItem, useItem } from './itemStore'
import { isExclusive, isOwnServerPack } from '../playhub/data'
import { ONEBLOCK_PACK } from '../../lib/ownServer'
import { ABONENT_SLUG } from '../abonent/content'
import { openSearchWith, useCatalogSearch } from './catalogSearch'
import { wireCatalogMarks } from './catalogMarks'
import '../../styles/pixel/catalog2.css'
import '../../styles/pixel/cat-side.css'
import '../../stage/catalog-stage.css'
import { intlTag, useLocale, useT } from '../../i18n'
import { searchQ } from '../../lib/searchQuery'

/** Заглушек в хвосте ленты — на экран вперёд: следующая страница грузится за два экрана до низа. */
const TAIL_SKEL = 18

/*
 * Каталог Millida в лаунчере — страница раздела millida.net один в один
 * (`mr-section-frame.tsx`): вкладки разделов сверху; слева колонка фильтров;
 * справа заголовок раздела, поиск по разделу, «N материалов», «Популярные |
 * Новые» и лента. У шейдеров и ресурс-паков лента карточками с обложкой, у
 * остальных — строками, как на сайте. В узком окне фильтры уходят в кнопку
 * «Фильтры», как на сайте ниже 1024px.
 *
 * Лаунчерное — только то, что сайт сделать не может: «Для: сборка» (куда
 * ставить) и кнопки строки («В сборку», «Новая сборка», «Установить»).
 */

function useNarrow(): boolean {
  const q = '(max-width: 1023px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setNarrow(m.matches)
    return onMediaChange(m, on)
  }, [])
  return narrow
}

/**
 * Аналитика поиска каталога: длина запроса и число найденных — сам текст не
 * уходит. Пишем, когда набор стих (~800 мс) и выдача пришла; один раз на запрос.
 */
function useSearchTrack(section: string, q: string, results: number | null) {
  const sent = useRef('')
  useEffect(() => {
    const key = section + '|' + q
    if (q.length < 2 || results === null || sent.current === key) return
    const t = setTimeout(() => {
      sent.current = key
      track('catalog_search', { section, ...searchQ(q), len: q.length, results })
    }, 800)
    return () => clearTimeout(t)
  }, [section, q, results])
}

/** Поиск по разделу: выдача меняется по мере набора (пауза 450 мс, от двух букв). */
/**
 * Запрос раздела. Поля в каталоге больше нет: ищут лупой — слой поиска лаунчера (лупа, «/», Ctrl K) кладёт запрос
 * сюда, в открытый раздел. Здесь — только сам запрос плашкой: нажать — открыть поиск с ним, крестик — сбросить.
 */
function SearchField({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const t = useT()
  const commit = useRef(onCommit)
  commit.current = onCommit
  useEffect(() => {
    const target = { label, commit: (q: string) => commit.current(q.trim()) }
    useCatalogSearch.setState({ target })
    return () => {
      if (useCatalogSearch.getState().target === target) useCatalogSearch.setState({ target: null })
    }
  }, [label])
  if (!value)
    return (
      <button type="button" className="seg mr-qlupa wide" aria-label={label} data-track="search_open" onClick={() => openSearchWith('')}>
        <Icon id="i-search" />
        {t('Поиск')}
      </button>
    )
  return (
    <div className="mr-qchip" role="search">
      <button type="button" className="mr-qchip-q" data-track="search_reopen" onClick={() => openSearchWith(value)}>
        <Icon id="i-search" />
        <b>«{value}»</b>
      </button>
      <button type="button" className="mr-qchip-x" aria-label={t('Очистить поиск')} data-track="search_clear" onClick={() => onCommit('')}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}

/** Запас подгрузки: два экрана в обе стороны. Проценты считаются от листаемой коробки. */
const TWO_SCREENS = '200% 0px'

/** Ближайший предок, который сам листается (в лаунчере — `.content`); нет — окно. */
function scrollRootOf(el: HTMLElement): HTMLElement | null {
  // Сначала по имени: обход с getComputedStyle посреди отрисовки пересчитывал стили всего каталога (25 мс на слабом ПК).
  const content = el.closest<HTMLElement>('.content')
  if (content) return content
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if (o === 'auto' || o === 'scroll') return p
  }
  return null
}

/**
 * Подгрузка следующей страницы при прокрутке — как `MrAutoMore` сайта.
 * Наблюдатель смотрит в ту коробку, что листается (`.content`), а не в окно: с корнем-окном запас
 * rootMargin не работал, и страница грузилась, когда низ ленты уже упёрся в край. Пока до низа меньше
 * двух экранов, страницы идут подряд, одна за другой. Хвост ленты держат заглушки плиток
 * (`TileSkeleton` в сетке), кнопка «Показать ещё» видна только после сбоя — когда страница ничего не принесла.
 */
function AutoMore({ onMore, busy, n }: { onMore: () => void; busy: boolean; /** Сколько уже в ленте — сам догружаем, только если прошлый раз что-то пришло. */ n?: number }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const fn = useRef(onMore)
  fn.current = onMore
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && fn.current(), { root: scrollRootOf(el), rootMargin: TWO_SCREENS })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const lastN = useRef(-1)
  useEffect(() => {
    if (busy) return
    const el = ref.current
    if (!el) return
    // Ничего не пришло (сбой сети) — не долбим сервер в цикле: дальше по кнопке.
    if (n !== undefined && n === lastN.current) {
      setStalled(true)
      return
    }
    lastN.current = n ?? -1
    setStalled(false)
    // Низ ленты всё ещё ближе двух экранов — берём следующую страницу. Спрашиваем наблюдателя, а не размеры: они заставляют считать раскладку сразу.
    const once = new IntersectionObserver(
      (es) => {
        once.disconnect()
        if (es.some((e) => e.isIntersecting)) fn.current()
      },
      { root: scrollRootOf(el), rootMargin: TWO_SCREENS },
    )
    once.observe(el)
    return () => once.disconnect()
  }, [busy, n])
  const manual = n === undefined || stalled
  return (
    <div ref={ref} className={manual ? 'mr-more' : 'mr-more is-auto'}>
      {manual ? (
        <button className={'btn md secondary' + (busy ? ' cat-busy' : '')} disabled={busy} data-track="load_more" onClick={onMore}>
          {busy ? (
            <>
              <span className="mr-spin" aria-hidden="true" />
              {t('Загружаю…')}
            </>
          ) : (
            t('Показать ещё')
          )}
        </button>
      ) : null}
    </div>
  )
}

/** «Для: сборка» — куда ставит «В сборку»; «Только подходящее» сужает выдачу под неё. */
/** Разделы, что ставятся в сборку: над ними всегда видно «Ставим в: сборка» (владелец 16.12.2026). */
/** Ставится в сборку игрока. Плагины и серверные сборки живут на сервере: «Ставим в: Fabric» над ними врало. */
const buildBound = (sec: SiteSection): boolean => sec.source === 'listing' && !['modpack', 'world', 'plugin', 'serverpack'].includes(sec.kind)

function ForBuild({ sec }: { sec: SiteSection }) {
  const { target } = useCatalogCtx()
  if (target.kind === 'server') return null
  return <ForBuildInner sec={sec} />
}

const FIT_PREF = 'catalog-fit'
const fitPref = (): boolean => {
  try {
    return localStorage.getItem(FIT_PREF) !== 'all'
  } catch {
    return true
  }
}

function ForBuildInner({ sec }: { sec: SiteSection }) {
  const profiles = useProfiles((s) => s.profiles)
  const selected = useProfiles((s) => s.selected)
  const targetBuild = useMods((s) => s.targetBuild)
  const version = useSite((s) => s.version)
  const loader = useSite((s) => s.loader)
  const page = useSite((s) => s.page)
  const total = useSite((s) => s.total)
  const hidden = sec.kind === 'modpack' || sec.kind === 'world'
  const none = !profiles.length
  const name = pickTargetName(targetBuild, profiles.map((p) => p.name), selected || '')
  const target = profiles.find((p) => p.name === name) || null
  const withLoader = sec.kind === 'mod'
  const scope = (p: Profile) => ({ version: p.version, loader: withLoader ? loaderId(p) : null })
  const scoped = !!target && version === target.version && (!withLoader || loader === loaderId(target))

  // По умолчанию — только то, что запустится в сборке (как Modrinth App, когда выбран
  // профиль). Версия и ядро ставятся до первого запроса раздела (setSectionScope) — один
  // запрос вместо двух; здесь — только если раздел уже открыт без них.
  useEffect(() => {
    if (hidden || none || !target) return
    const t = target
    setSectionScope((slug) => {
      const s = sectionBySlug(slug)
      const kind = s.kind
      if (!fitPref() || !buildBound(s)) return null
      return { version: t.version, loader: kind === 'mod' ? loaderId(t) : null }
    })
    const st = useSite.getState()
    if (fitPref() && !st.version && !st.loader) st.patch(scope(t))
    return () => setSectionScope(null)
  }, [hidden, target?.name])

  if (hidden) return null
  const current = page ? total : null
  return (
    <CatalogFor
      build={target}
      builds={profiles}
      scoped={scoped}
      custom={!scoped && (!!version || !!loader)}
      fitCount={scoped ? current : null}
      allCount={scoped ? null : current}
      onScope={(on) => {
        if (!target) return
        try {
          localStorage.setItem(FIT_PREF, on ? 'fit' : 'all')
        } catch {
          /* не запомнится */
        }
        useSite.getState().patch(on ? scope(target) : { version: null, loader: null })
      }}
      onSelect={(n) => {
        useMods.getState().scopeTo(n)
        const p = useProfiles.getState().profiles.find((x) => x.name === n)
        if (p && (scoped || fitPref())) useSite.getState().patch(scope(p))
      }}
      onNew={() => {
        if (target) setNewBuildPreset({ version: target.version, loader: loaderId(target) })
        openModal('nbModal')
      }}
    />
  )
}

/** Лента CurseForge — запас: каталог Millida по картам ничего не ответил. */
function MapsPane({ narrow }: { narrow: boolean }) {
  const t = useT()
  const mods = useMods()
  useEffect(() => {
    void mods.load()
    ;(hasTauri() ? listVersions() : Promise.resolve(F_VERS.slice(1)))
      .then((vs) => useMods.getState().setVers(vs))
      .catch(() => useMods.getState().setVers(F_VERS.slice(1)))
  }, [])
  const reload = () => void useMods.getState().load()
  useSearchTrack('maps', mods.mq.trim(), mods.hits.length ? mods.hits.length : mods.notice ? 0 : null)
  const filters = (
    <FilterBar
      chips={[
        {
          id: 'version',
          label: t('Версия'),
          search: true,
          wide: true,
          opts: mods.vers.map((v) => ({ key: v, label: v, active: mods.fVer === v, onPick: () => (mods.set({ fVer: mods.fVer === v ? ANY_VERSION : v }), reload()) })),
        },
        {
          id: 'category',
          label: t('Тема'),
          opts: WORLD_CATS.filter(([id]) => id).map(([id, label]) => ({
            key: String(id),
            label: t(label),
            active: mods.fWorldCat === id,
            onPick: () => (mods.set({ fWorldCat: mods.fWorldCat === id ? 0 : id }), reload()),
          })),
        },
      ]}
      sort={twoSorts(mods.fSort === 'newest' ? 'new' : 'popular', (v) => (mods.set({ fSort: v === 'new' ? 'newest' : 'downloads' }), reload()))}
    />
  )
  const sec = sectionBySlug('maps')
  return (
    <Frame
      sec={sec}
      narrow={narrow}
      filters={filters}
      search={<SearchField value={mods.mq} label={t('Поиск по разделу «{name}»', { name: sec.title })} onCommit={(q) => (mods.set({ mq: q }), reload())} />}
      count={mods.hits.length ? mods.count : null}
      sort={null}
    >
      {mods.notice && !mods.hits.length ? (
        <CatalogNotice note={{ icon: mods.notice === mapsAppOnlyNotice() ? 'i-download' : 'i-search', title: mods.notice === mapsAppOnlyNotice() ? t('Карты — в приложении') : t('Ничего не нашлось') }} />
      ) : !mods.hits.length ? (
        <div className="mr-list">
          <RowSkeleton />
        </div>
      ) : (
        <>
          <div className="mr-list">
            {mods.hits.map((h, i) => (
              <HitRow key={(h.cfid || h.slug || '') + ':' + i} h={h} pos={i} />
            ))}
          </div>
          {mods.showMore ? <AutoMore busy={false} onMore={() => void useMods.getState().load(true)} /> : null}
        </>
      )}
    </Frame>
  )
}

/**
 * Карты из каталога хостинга (`/hosting/catalog/curseforge?type=map`) — в панели
 * сервера: те же рамка, поиск и строки, кнопка — «На сервер».
 */
function HostMapsPane({ narrow }: { narrow: boolean }) {
  const t = useT()
  const [q, setQ] = useState('')
  const [ver, setVer] = useState<string | null>(null)
  const [hits, setHits] = useState<MapHit[] | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const seq = useRef(0)
  const load = (offset?: number) => {
    const my = ++seq.current
    setBusy(true)
    setFailed(false)
    if (!offset) setHits(null)
    host
      .searchCurse({ type: 'map', query: q || undefined, version: ver || undefined, offset })
      .then((r) => {
        if (my !== seq.current) return
        const got = (r.hits || []) as MapHit[]
        setHits((old) => (offset ? [...(old || []), ...got] : got))
        setNext(r.hasMore ? r.nextOffset : null)
        if (!r.enabled) setFailed(true)
      })
      .catch(() => my === seq.current && (setFailed(true), setHits((h) => h || [])))
      .finally(() => my === seq.current && setBusy(false))
  }
  useEffect(() => load(), [q, ver])
  useSearchTrack('maps', q, hits ? hits.length : null)
  const sec = sectionBySlug('maps')
  const filters = (
    <FilterBar chips={[{ id: 'version', label: t('Версия'), search: true, wide: true, opts: F_VERS.slice(1).map((v) => ({ key: v, label: v, active: ver === v, onPick: () => setVer(ver === v ? null : v) })) }]} />
  )
  return (
    <Frame
      sec={sec}
      narrow={narrow}
      filters={filters}
      search={<SearchField value={q} label={t('Поиск по разделу «{name}»', { name: sec.title })} onCommit={setQ} />}
      count={null}
      sort={null}
    >
      {failed && !(hits && hits.length) ? (
        <CatalogNotice note={{ fail: () => load(), retryKey: 'catalog:maps' }} />
      ) : hits === null ? (
        <div className="mr-list">
          <RowSkeleton />
        </div>
      ) : !hits.length ? (
        <CatalogNotice note={{ icon: 'i-search', title: t('Ничего не нашлось') }} />
      ) : (
        <>
          <div className={'mr-list' + (busy ? ' cat-dim' : '')}>
            {hits.map((m, i) => (
              <MapRow key={m.id} m={m} pos={i} />
            ))}
          </div>
          {next !== null ? <AutoMore busy={busy} onMore={() => !busy && load(next)} /> : null}
        </>
      )}
    </Frame>
  )
}

function Frame({
  sec,
  narrow,
  filters,
  search,
  count,
  sort,
  refreshing = false,
  note = null,
  lead = null,
  stage = null,
  children,
}: {
  sec: SiteSection
  narrow: boolean
  filters: React.ReactNode
  search: React.ReactNode
  count: string | null
  sort: React.ReactNode
  /** Лента обновляется: тонкая полоса сверху, старые карточки остаются на месте. */
  refreshing?: boolean
  /** Вместо числа в заголовке, пока ждём долгий ответ (место то же — лента не сдвигается). */
  note?: string | null
  /** Над поиском: баннер главной каталога. */
  lead?: React.ReactNode
  /** Сцена каталога: карточка под рамкой — крупно над лентой. */
  stage?: React.ReactNode
  children: React.ReactNode
}) {
  // Колонка фильтров не длиннее видимой области прокрутки: высоту шапки над ней
  // меряем, а не угадываем (было 100vh − 124px — низ «Категорий» и «Цена» уходили
  // за край окна и не долистывались, 06.10.2026).
  const aside = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = aside.current
    if (!el) return
    let box: HTMLElement | null = el.parentElement
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    if (!box) return
    const sc = box
    // До прилипания колонка начинается ниже (под разделами) — её низ уходил за окно, а
    // overscroll-behavior: contain не давал долистать страницу. Высота = от её верха до низа окна.
    // Раз в кадр и только при настоящей разнице: запись стиля на каждое событие прокрутки
    // дёргала раскладку всей страницы — шапка «подлагивала» при листании (10.10.2026).
    let frame = 0
    let last = -1
    const fit = () => {
      frame = 0
      const bottom = sc.getBoundingClientRect().bottom
      const top = Math.max(el.getBoundingClientRect().top, sc.getBoundingClientRect().top + 12)
      // Каталог уменьшен (zoom 0.88): экранные пиксели → пиксели CSS колонки. Без этого
      // колонка была на 12% короче окна и снизу торчал пустой фон (владелец 10.10.2026).
      const zoom = el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1
      const h = Math.max(240, Math.round((bottom - top - 16) / (zoom || 1)))
      if (Math.abs(h - last) < 2) return
      last = h
      el.style.setProperty('max-height', h + 'px')
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(fit)
    }
    fit()
    const ro = new ResizeObserver(soon)
    ro.observe(sc)
    sc.addEventListener('scroll', soon, { passive: true })
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame)
      sc.removeEventListener('scroll', soon)
    }
  }, [narrow])
  return (
    <div className="mr-layout is-bar">
      <div className="mr-main">
        {lead}
        {/* Одна строка вместо трёх (владелец 06.10.2026: «до карточек полэкрана»): поиск, «Для: сборка»,
            а заголовок раздела — мелкой подписью с числом. */}
        {/* Одна строка (владелец 15.12.2026): запрос, сборка, фильтры с сортировкой и вид — мгновенно, без «Применить». */}
        <div className="mr-toolbar mr-toolbar-one">
          {search}
          {filters}
          <div className="mr-toolbar-row">
            {count ? (
              <span className="mr-count">{count}</span>
            ) : note ? (
              <span className="mr-count mr-slow" role="status">
                <span className="mr-spin" aria-hidden="true" />
                {note}
              </span>
            ) : (
              <span className="mr-count" />
            )}
            {sort}
          </div>
        </div>
        {stage}
        <div className={'mr-loadbar' + (refreshing ? ' on' : '')} aria-hidden="true" />
        {/* Заголовок раздела — для чтеца: на экране раздел уже выделен в колонке слева (владелец 16.12.2026: «каждая лишняя строка — вычеркнуть»). */}
        <h1 className="mr-h1 mr-h1-sm vh">{sec.h1}</h1>
        {children}
      </div>
    </div>
  )
}

/** Разделы — предметами Minecraft, как вкладки творческого инвентаря (владелец 10.10.2026: «иконки ни о чём»). */
const GROUP_ART: Record<string, string> = {
  all: 'nether_star',
  packs: 'chest',
  mods: 'crafting_table',
  graphics: 'painting',
  worlds: 'compass',
  looks: 'steve_glow',
  servers: 'redstone_lamp_on',
  purchases: 'diamond',
}

type FeedView = 'list' | 'gallery'

/** The only standing entry to the AI builder: a toolbar button of the modpack feed, not a mascot on every screen. */
function AiBuildEntry() {
  const t = useT()
  return (
    <button type="button" className="btn sm secondary" data-sound="open" data-track="ai_builder_open" data-src="catalog" onClick={() => openMilli({ src: 'catalog' })}>
      <Icon id="i-sparkle" />
      {t('Собрать с ИИ')}
    </button>
  )
}

/** Вид ленты на раздел (как у Modrinth: список или карточки с картинкой), запоминается. */
function useFeedView(sec: SiteSection): [FeedView, (v: FeedView) => void] {
  const key = 'catalog-view:' + sec.slug
  const read = (): FeedView => {
    try {
      const v = localStorage.getItem(key)
      if (v === 'list' || v === 'gallery') return v
    } catch {
      /* без хранилища — вид по умолчанию */
    }
    // По умолчанию — карточки с картинкой, как у Modrinth (владелец 10.10.2026: «со старта должно быть вот так»).
    return 'gallery'
  }
  const [view, setView] = useState<FeedView>(read)
  useEffect(() => setView(read()), [sec.slug])
  return [
    view,
    (v) => {
      setView(v)
      try {
        localStorage.setItem(key, v)
      } catch {
        /* не запомнится — не страшно */
      }
    },
  ]
}

function ViewToggle({ view, onPick }: { view: FeedView; onPick: (v: FeedView) => void }) {
  const t = useT()
  return (
    <div className="segs mr-view" role="group" aria-label={t('Вид ленты')}>
      <button className={'seg' + (view === 'list' ? ' on' : '')} aria-pressed={view === 'list'} aria-label={t('Списком')} data-tip={t('Списком')} data-track="feed_view_list" onClick={() => onPick('list')}>
        <Icon id="i-list" />
      </button>
      <button className={'seg' + (view === 'gallery' ? ' on' : '')} aria-pressed={view === 'gallery'} aria-label={t('Карточками')} data-tip={t('Карточками')} data-track="feed_view_gallery" onClick={() => onPick('gallery')}>
        <Icon id="i-grid" />
      </button>
    </div>
  )
}

/** После скольких карточек ленты встаёт полка «Сборки на русском»: два ряда по три. */
const SHELF_AT = 6

/**
 * «Сборки на русском» — своя полка внутри ленты «Рекомендуемых», после первых рядов:
 * первым идёт эксклюзив студии, переводы заметны, но не громче премиума (владелец
 * 12.10.2026). Один ряд с прокруткой, как полки
 * магазина. С фильтром «На русском» полки нет: фильтр виден плашкой в панели.
 */
function RuShelf({
  cards,
  total,
  only,
  sec,
  onOpenPack,
  onToggle,
}: {
  cards: SiteCard[]
  total: number
  only: boolean
  sec: SiteSection
  onOpenPack?: (slug: string) => boolean | void
  onToggle: () => void
}) {
  const t = useT()
  const row = useRef<HTMLDivElement>(null)
  const step = (dir: 1 | -1) => {
    const el = row.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' })
  }
  // С фильтром «На русском» строки-статуса нет (20.12): фильтр уже виден в панели плашкой «На русском ×».
  if (only) return null
  return (
    <section className="mr-ru" aria-label={t('Сборки на русском')}>
      <header className="mr-ru-head">
        <h2>
          <i className="mr-ru-badge" aria-hidden="true">
            RU
          </i>
          {t('Сборки на русском')}
        </h2>
        <span className="mr-ru-nav">
          <button className="mr-ru-link" data-track="ru_shelf_all" onClick={onToggle}>
            {t('Все {n}', { n: total })}
            <Icon id="i-chev-r" />
          </button>
          <button className="mr-ru-arrow" aria-label={t('Назад')} data-track="ru_shelf_prev" onClick={() => step(-1)}>
            <Icon id="i-chev-l" />
          </button>
          <button className="mr-ru-arrow" aria-label={t('Дальше')} data-track="ru_shelf_next" onClick={() => step(1)}>
            <Icon id="i-chev-r" />
          </button>
        </span>
      </header>
      <div className="mr-ru-row mr-galgrid is-big" ref={row}>
        {cards.map((c, i) => (
          <SiteGalleryCard key={'ru:' + c.slug} card={c} sec={sec} list="ru_shelf" pos={i} onOpenPack={onOpenPack} />
        ))}
      </div>
    </section>
  )
}

/**
 * «Добавить на сервер» (владелец 16.12.2026: «OneBlock нельзя поставить на сервер — это же сервер»): без наших
 * серверов (OneBlock, PrisonRPG, Pixelmon) и без платных сборок, у которых нет серверной версии. Arcania пока остаётся.
 */
const fitsServer = (c: SiteCard): boolean => {
  if (c.slug === ONEBLOCK_PACK || isOwnServerPack(c.slug)) return false
  if (/^arcania/.test(c.slug)) return true
  return !(c.premium || c.exclusive || c.premiumCard || isExclusive(c.slug) || c.slug === ABONENT_SLUG)
}

function SectionPane({ sec, narrow, staged, onOpenPack }: { sec: SiteSection; narrow: boolean; /** Каталог на экране сам по себе, а не внутри сборки или сервера: есть сцена. */ staged: boolean; onOpenPack?: (slug: string) => boolean | void }) {
  const t = useT()
  const store = useCatalogCtx().store
  const s = store()
  const q = s.q.trim()
  useSearchTrack(sec.slug, q, s.page && !s.busy ? s.total : s.failed ? 0 : null)
  const searching = q.length >= 2
  const tail = useMemo(() => mrTail(s.items, s.mr, s.page, s.pages, peekHit, searching), [s.items, s.mr, s.page, s.pages, searching])
  const cfRows = useMemo(() => cfTail(s.items, tail, s.cf, s.page, s.pages, peekHit, searching), [s.items, tail, s.cf, s.page, s.pages, searching])
  // Одно число — материалы Millida под фильтры (хвост Modrinth в заголовок не идёт: «86 036» сбивал).
  const count = s.page ? materials(s.total) : null
  const items = useMemo(
    () => (sec.kind === 'mod' && (s.sort ?? 'recommended') === 'recommended' && !searching ? librariesLast(s.items) : s.items),
    [s.items, s.sort, sec.kind, searching],
  )
  const hideInstalled = useCatalogHide((h) => h.installed)
  const excluded = useCatalogHide((h) => h.excluded)
  const installedIds = useMods((m) => m.installedIds)
  const keep = (c: SiteCard) => keepCard(c, hideInstalled && store === useSite && SITE_SECTIONS.includes(sec) ? installedIds : null, excluded) && (store === useSite || fitsServer(c))
  const kept = items.filter(keep)
  // На сервер Arcania — первой (владелец 16.12.2026: «Arcania можно ставить на сервер, первой или в топе»).
  const shownItems = store === useSite || searching ? kept : [...kept.filter((c) => /^arcania/.test(c.slug)), ...kept.filter((c) => !/^arcania/.test(c.slug))]
  const shownTail = tail.filter(keep)
  const shownCf = cfRows.filter(keep)
  // Каталог не ответил — фильтровать нечего, а серые чипы без ответа стояли бы вечно.
  const filters = s.failed && !s.facets ? null : (
    <SiteFilters
      sec={sec}
      facets={s.facets}
      version={s.version}
      loader={s.loader}
      horizon={sec.kind === 'mod' && store === useSite}
      category={s.category}
      access={sec.slug === 'modpacks' && store === useSite ? s.access : undefined}
      ruCount={sec.slug === 'modpacks' && store === useSite ? s.ruTotal : 0}
      use={s.use}
      price={s.price}
      side={s.side}
      sort={s.sort}
      searching={searching}
      serverSorts={s.serverSorts}
      onSort={(v) => s.patch({ sort: v })}
      onPatch={(p) => s.patch(p)}
      onReset={() => s.reset()}
    />
  )
  const loading = !s.page && !s.failed
  // Загрузчик «Horizon»: вместо ленты сайта — наши моды Horizon, ставятся в сборку Horizon.
  const horizonOn = sec.kind === 'mod' && store === useSite && s.loader === 'horizon'
  // Умный поиск (smartQuery.ts): разбираем «хоррор хуйня» в фильтры, раздел, версию и ядро.
  const [smart, setSmart] = useState<(SmartResult & { raw: string }) | null>(null)
  useEffect(() => setSmart(null), [sec.slug])
  // Что выставил прошлый умный запрос — новый запрос это заменяет, а не складывает
  // (было: «хоррор», потом «приключения» — искало хоррор И приключения, 10.10.2026).
  const smartKeys = useRef<('category' | 'use' | 'version' | 'loader')[]>([])
  const commitSmart = (raw: string) => {
    const text = raw.trim()
    const clear: Parameters<typeof s.patch>[0] = {}
    for (const k of smartKeys.current) clear[k] = null
    smartKeys.current = []
    if (!text) {
      setSmart(null)
      s.patch({ ...clear, q: '' })
      return
    }
    const f = s.facets
    const r = smartQuery(text, sec.slug, f ? { categories: f.categories.map((c) => c.value), uses: (f.uses || []).map((u) => ({ value: u.value, label: u.label })) } : null)
    const patch: Parameters<typeof s.patch>[0] = { ...clear, q: r.q }
    // Тема из запроса — единственная тема: прошлые «Для чего» и категория снимаются.
    if (r.category || r.use) {
      patch.category = r.category
      patch.use = r.use
    }
    if (r.version) patch.version = r.version
    if (r.loader && sec.loaderAxis) patch.loader = r.loader
    smartKeys.current = (['category', 'use', 'version', 'loader'] as const).filter((k) => patch[k] != null)
    if (r.section && r.section !== sec.slug && sectionBySlug(r.section).source === 'listing') {
      const st = store.getState()
      st.setSection(r.section as SiteSection['slug'])
      // У нового раздела свои категории: повторяем разбор, когда придут его фильтры.
      const again = () => {
        const nf = store.getState().facets
        const r2 = smartQuery(text, r.section!, nf ? { categories: nf.categories.map((c) => c.value), uses: (nf.uses || []).map((u) => ({ value: u.value, label: u.label })) } : null)
        const p2: Parameters<typeof s.patch>[0] = { q: r2.q }
        if (r2.category) p2.category = r2.category
        if (r2.use) p2.use = r2.use
        if (r2.version) p2.version = r2.version
        if (r2.loader && sectionBySlug(r.section!).loaderAxis) p2.loader = r2.loader
        store.getState().patch(p2)
      }
      let tries = 0
      const wait = () => (store.getState().facets || ++tries > 30 ? again() : window.setTimeout(wait, 100))
      window.setTimeout(wait, 100)
      return
    }
    setSmart(r.chips.length ? { ...r, raw: text } : null)
    s.patch(patch)
  }
  const [view, setView] = useFeedView(sec)
  const gallery = view === 'gallery'
  // «Рекомендуемые» сборок: полка переводов на русском — после первых рядов. Эксклюзив студии —
  // обычной карточкой первым, с плашкой «Эксклюзив» (владелец 12.10.2026: широкая — «хуйня»).
  const packsFeed = sec.slug === 'modpacks' && store === useSite
  const showcase = packsFeed && s.sort === 'recommended' && !searching && s.access === 'all'
  const shelf =
    showcase && s.ruShelf.length ? (
      <RuShelf cards={s.ruShelf} total={s.ruTotal} only={false} sec={sec} onOpenPack={onOpenPack} onToggle={() => s.patch({ access: 'ru' })} />
    ) : null
  // Карточки ленты — как на проде (владелец 16.12.2026: «карточки были охуенные — зачем квадраты?»): сетка вниз.
  const Card = gallery ? SiteGalleryCard : SiteRow
  // Сборки и моды — плотные карточки как в Modrinth App (владелец 20.12.2026: «по две в ряд — мало»): значок слева, 3–4 в ряд.
  const feedClass = gallery ? 'mr-galgrid' + (sec.gallery ? '' : ' is-big is-dense') : 'mr-list'
  // Пока у ленты есть следующая страница, её хвост — заглушки плиток: место под будущие плитки занято
  // заранее, при быстрой прокрутке пустот нет, а пришедшие плитки встают на их место без сдвига.
  const tailSkel = gallery && !!nextLoad(s)
  // Раздел «Все» — обычная лента вниз, как на проде (владелец 16.12.2026: «листается влево, а не списком — странно»).
  // Ряды вбок — только на главной PS5 (CatalogMain). Баннер сверху — пока нет поиска.
  const banner = sec.slug === 'all' && store === useSite && !q
  const onStage = [...shownItems, ...(shelf ? s.ruShelf : []), ...shownTail, ...shownCf]
  const stage = staged && !horizonOn && !s.failed && (loading || onStage.length > 0)
  useListShade('playhub', staged && !stage)
  return (
    <Frame
      sec={sec}
      narrow={narrow}
      filters={filters}
      search={
        <div className="mr-smart">
          <SearchField value={s.q} label={sec.kind === 'modpack' ? t('Что ищешь? Например: страшное с другом') : t('Поиск по разделу «{name}»', { name: sec.title })} onCommit={commitSmart} />
          {smart && smart.chips.length ? (
            <div className="mr-smart-chips" aria-live="polite">
              <span className="mr-smart-h">{t('Понял так:')}</span>
              {smart.chips.map((c) => (
                <span key={c} className="mr-smart-chip">
                  {t(c)}
                </span>
              ))}
              {smart.q ? <span className="mr-smart-chip is-q">«{smart.q}»</span> : null}
              <button
                className="mr-smart-x"
                aria-label={t('Искать как написал')}
                data-track="smart_search_raw"
                onClick={() => {
                  setSmart(null)
                  const undo: Parameters<typeof s.patch>[0] = {}
                  for (const k of smartKeys.current) undo[k] = null
                  smartKeys.current = []
                  s.patch({ ...undo, q: smart.raw })
                }}
              >
                {t('Искать как написал')}
              </button>
            </div>
          ) : null}
        </div>
      }
      count={horizonOn ? null : count}
      note={loading && s.slow ? t('сервер отвечает дольше обычного…') : null}
      sort={
        <>
          {packsFeed ? <AiBuildEntry /> : null}
          <ViewToggle view={view} onPick={setView} />
        </>
      }
      refreshing={s.busy && s.page > 0}
      lead={banner ? <CatalogBanner onOpenPack={onOpenPack} /> : null}
      stage={stage ? <CatalogStage cards={onStage} art={sec.gallery || sec.kind === 'modpack'} pack={sec.kind === 'modpack'} /> : null}
    >
      {horizonOn ? (
        <HorizonModsPaneLate q={q} />
      ) : s.failed ? (
        <CatalogNotice note={{ fail: () => s.load(), retryKey: 'catalog:list' }} />
      ) : loading ? (
        <div className={feedClass}>
          <RowSkeleton gallery={gallery} actions={sec.kind !== 'plugin' && sec.kind !== 'serverpack'} />
        </div>
      ) : !shownItems.length && !shownTail.length && !shownCf.length ? (
        <CatalogNotice
          note={
            q || activeFilters(s)
              ? { icon: 'i-search', title: t('Покажем весь раздел?'), action: { label: t('Показать всё'), onClick: () => s.reset() } }
              : { icon: 'i-inbox', title: t('Здесь пока пусто') }
          }
        />
      ) : (
        <>
          {packsFeed && s.access === 'ru' ? (
            <RuShelf cards={s.items} total={s.ruTotal} only sec={sec} onOpenPack={onOpenPack} onToggle={() => s.patch({ access: 'all' })} />
          ) : null}
          {shownItems.length ? (
            <div className={feedClass + (shelf ? ' has-shelf' : '') + (s.busy && s.page === 1 ? ' is-refreshing' : '')}>
              {shownItems.map((c, i) => (
                <Fragment key={c.slug}>
                  {shelf && i === SHELF_AT ? shelf : null}
                  {/* В «Все» строка ставится и открывается в своём настоящем разделе. */}
                  <Card card={c} sec={sec.slug === 'all' && c.section ? sectionBySlug(c.section) : sec} list={sec.slug} pos={i} onOpenPack={onOpenPack} />
                </Fragment>
              ))}
              {shelf && shownItems.length <= SHELF_AT ? shelf : null}
              {tailSkel && !shownTail.length && !shownCf.length ? <RowSkeleton gallery={gallery} n={TAIL_SKEL} from={shownItems.length} /> : null}
            </div>
          ) : null}
          {shownTail.length ? (
            <>
              <div className="mr-src-divider" role="separator">
                <span>{t('Ещё с Modrinth')}</span>
              </div>
              <div className={feedClass + (s.busy && s.page === 1 ? ' is-refreshing' : '')}>
                {shownTail.map((c, i) => (
                  <Card key={'mr:' + c.slug} card={c} sec={sec} pos={s.items.length + i} onOpenPack={onOpenPack} />
                ))}
                {tailSkel && !shownCf.length ? <RowSkeleton gallery={gallery} n={TAIL_SKEL} from={shownItems.length + shownTail.length} /> : null}
              </div>
            </>
          ) : null}
          {shownCf.length ? (
            <>
              <div className="mr-src-divider" role="separator">
                <span>{t('Ещё с CurseForge')}</span>
              </div>
              <div className={feedClass + (s.busy && s.page === 1 ? ' is-refreshing' : '')}>
                {shownCf.map((c, i) => (
                  <Card key={'cf:' + c.slug} card={c} sec={sec} pos={s.items.length + tail.length + i} onOpenPack={onOpenPack} />
                ))}
                {tailSkel ? <RowSkeleton gallery={gallery} n={TAIL_SKEL} from={shownItems.length + shownTail.length + shownCf.length} /> : null}
              </div>
            </>
          ) : null}
          {nextLoad(s) ? <AutoMore busy={s.busy} n={s.items.length + s.mr.length} onMore={() => !s.busy && void s.load(true)} /> : null}
        </>
      )}
    </Frame>
  )
}

/*
 * Скины — сетка `/skins/katalog` сайта (`/v2/skins`): рендер во весь рост, имя,
 * сколько носят. «В гардероб» — то же, что «Скачать в лаунчере» на сайте
 * (millida://install/skins/<id>): скин ложится в гардероб аккаунта и надевается.
 */
function SkinsPane() {
  const t = useT()
  const locale = useLocale()
  const sec = sectionBySlug('skins')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'popular' | 'new'>('popular')
  const tag = useSkinTag((st) => st.tag)
  const [tags, setTags] = useState<{ slug: string; label: string }[]>([])
  const [items, setItems] = useState<SkinTile[] | null>(null)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(0)
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [first, setFirst] = useState(false)
  const [failed, setFailed] = useState(false)
  const seq = useRef(0)
  useEffect(() => {
    let alive = true
    void loadSkinTags()
      .then((l) => alive && setTags(l))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [locale])
  const load = (p = 1) => {
    const my = ++seq.current
    setBusy(true)
    setFirst(p === 1)
    setFailed(false)
    // Новая выдача не стирает старую до ответа: сетка не мигает пустотой (обновление — полосой).
    loadSkins({ q, sort, page: p, tag: tag ? tag.slug : null })
      .then((r) => {
        if (my !== seq.current) return
        setItems((old) => (p > 1 ? [...(old || []), ...r.items.filter((x) => !(old || []).some((o) => o.id === x.id))] : r.items))
        setPage(r.page)
        setPages(r.pages)
        setTotal(r.total)
      })
      .catch(() => my === seq.current && (setFailed(true), setItems((i) => i || [])))
      .finally(() => my === seq.current && setBusy(false))
  }
  useEffect(() => load(1), [q, sort, tag?.slug, locale])
  useSearchTrack('skins', q.trim(), items ? total : null)
  // Популярные метки первыми — те, что ищут дети чаще всего; выбранная — всегда видна.
  const shownTags = tags.slice(0, 18)
  if (tag && !shownTags.some((t) => t.slug === tag.slug)) shownTags.unshift(tag)
  return (
    <div className="mr-main mr-skins">
      <header className="mr-head">
        <h1 className="mr-h1">
          {sec.h1}
          {items ? <span className="mr-h1-n">{plural(total, t('{n} скин', { n: total.toLocaleString(intlTag()) }), t('{n} скина', { n: total.toLocaleString(intlTag()) }), t('{n} скинов', { n: total.toLocaleString(intlTag()) }))}</span> : null}
        </h1>
      </header>
      <div className="mr-toolbar">
        <SearchField value={q} label={t('Поиск скинов: аниме, в худи, девочка…')} onCommit={setQ} />
        <div className="mr-toolbar-row">
          <FilterBar chips={[]} sort={twoSorts(sort, setSort)} />
        </div>
      </div>
      {shownTags.length ? (
        <nav className="sk-chips" aria-label={t('Метки скинов')}>
          <button type="button" className={'sk-chip' + (!tag ? ' on' : '')} data-track="skin_tag_all" onClick={() => useSkinTag.getState().set(null)}>
            {t('Все')}
          </button>
          {shownTags.map((t) => (
            <button
              key={t.slug}
              type="button"
              className={'sk-chip' + (tag && tag.slug === t.slug ? ' on' : '')}
              data-track="skin_tag"
              data-id={t.slug}
              onClick={() => useSkinTag.getState().set(tag && tag.slug === t.slug ? null : t)}
            >
              {capFirst(skinTagLabel(t.label))}
            </button>
          ))}
        </nav>
      ) : null}
      <div className={'mr-loadbar' + (busy && first && items && items.length ? ' on' : '')} aria-hidden="true" />
      {failed && !(items && items.length) ? (
        <CatalogNotice note={{ fail: () => load(1), retryKey: 'catalog:skins' }} />
      ) : items === null ? (
        <div className="mr-skingrid">
          {Array.from({ length: 14 }, (_, i) => (
            <div key={i} className="card mr-skin cat-skel" aria-hidden="true">
              <span className="mr-skin-art skel"></span>
              <span className="mr-skin-name">
                <span className="skel-text" style={{ width: ['70%', '55%', '80%'][i % 3] }} />
              </span>
              <span className="btn sm secondary skel-btn"></span>
            </div>
          ))}
        </div>
      ) : !items.length ? (
        <CatalogNotice note={{ icon: 'i-search', title: tag || q ? t('Покажем все скины?') : t('Ничего не нашлось'), action: tag || q ? { label: t('Все скины'), onClick: () => (useSkinTag.getState().set(null), setQ('')) } : undefined }} />
      ) : (
        <>
          <div className="mr-skingrid">
            {items.map((k, i) => (
              <SkinCard key={k.id} k={k} pos={i} />
            ))}
          </div>
          {page < pages ? <AutoMore busy={busy} n={items.length} onMore={() => !busy && load(page + 1)} /> : null}
        </>
      )}
    </div>
  )
}

function SkinCard({ k, pos }: { k: SkinTile; pos: number }) {
  const t = useT()
  const name = skinName(k.title)
  return (
    <article className="card mr-skin" data-track="row_open" data-kind="skin" data-id={k.id} data-pos={pos} onClick={() => openItem({ kind: 'skin', skin: k })}>
      <span className="mr-skin-art" aria-hidden="true">
        <img src={k.renderUrl} alt="" loading={pos < 8 ? 'eager' : 'lazy'} draggable={false} />
        {k.wearers > 0 ? (
          <span className="mr-skin-wear">
            <Icon id="i-users" />
            {fmtNum(k.wearers)}
          </span>
        ) : null}
      </span>
      <span className="mr-skin-name">{name}</span>
      <button
        className="btn sm primary wear-on"
        data-track="skin_wear"
        onClick={(e) => {
          e.stopPropagation()
          void installFromCatalog('skins', k.id, { name, slim: k.model === 'slim' })
        }}
      >
        {t('Надеть')}
      </button>
    </article>
  )
}

/*
 * Сиды, головы, плащи — разделы сайта без файла для папки игры: сид — строка
 * для поля «Сид», голова — команда /give, плащи Mojang и OptiFine выдаёт не
 * лаунчер. Лента у них на сайте; плащ Millida надевается в гардеробе.
 */
function SitePane({ slug }: { slug: 'seeds' | 'heads' | 'capes' }) {
  const t = useT()
  const sec = sectionBySlug(slug)
  const vis = SECTION_VISUAL[slug]
  return (
    <div className="mr-main mr-sitepane">
      <header className="mr-head">
        <h1 className="mr-h1">{sec.h1}</h1>
      </header>
      <div className="card mr-sitecard">
        <span className="mr-sitecard-ic" style={{ color: vis.tint }}>
          <PxIcon name={vis.px} size={40} />
        </span>
        <div className="mr-sitecard-acts">
          {slug === 'capes' ? (
            <button className="btn md primary" data-track="capes_wardrobe" onClick={() => setScreen('skins')}>
              <PxIcon name="cape" size={16} /> {t('Гардероб')}
            </button>
          ) : null}
          <button className={'btn md ' + (slug === 'capes' ? 'secondary' : 'primary')} data-track={'site_' + slug} onClick={() => openExt('https://millida.net' + siteSectionPath(slug))}>
            <Icon id="i-ext" /> {t('На сайте')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Свой раздел рядом с разделами каталога: «Серверы» в «Ресурсах», «Ядра» в панели сервера. */
export interface ExtraTab {
  id: string
  label: string
  node: ReactNode
  /** Встать перед разделами каталога, а не после. */
  first?: boolean
  /** Пиксельный значок и его цвет — как у групп каталога. */
  px?: string
  tint?: string
  count?: number
}

/**
 * Каталог целиком. `content` — вкладка «Мои сборки»: только то, что ставят в
 * свою сборку, без раздела «Сборки». `target` — куда ставит: в сборку
 * («Ресурсы») или на сервер (вкладка контента панели хостинга) — компонент
 * один, поэтому кнопка, добавленная в строку, появляется в обоих местах
 * (приказ владельца 24.09.2026, 18:35).
 */
export function SiteCatalog({
  content,
  onOpenPack,
  servers,
  target = BUILD,
  extra,
}: {
  content?: boolean
  onOpenPack?: (slug: string) => boolean | void
  /** Раздел «Серверы» — лента мониторинга (владелец 24.09.2026, 18:29). */
  servers?: ReactNode
  target?: CatalogTarget
  extra?: ExtraTab[]
}) {
  const t = useT()
  const server = target.kind === 'server'
  const store = server ? useServerSite : useSite
  const section = store((s) => s.section)
  const [own, setOwn] = useState<string | null>(() => (extra && extra.find((x) => x.first) ? extra.find((x) => x.first)!.id : null))
  const narrow = useNarrow()
  const tabs = server ? SERVER_SECTIONS : content ? SITE_SECTIONS.filter((x) => x.kind !== 'modpack') : SITE_SECTIONS
  const seq = useHubTab((s) => s.seq)
  const starCount = useCatalogStars((s) => s.items.length)
  // Метки «Установлено» и «Обновить» — под ту сборку, куда ставит каталог; пересчёт сам при её смене и после установок.
  useEffect(() => {
    if (!server) wireCatalogMarks()
  }, [server])
  const extras: ExtraTab[] = [
    ...(extra || []),
    ...(servers ? [{ id: 'servers', label: t('Серверы'), node: servers, px: 'server', tint: 'var(--m-sec-servers)' }] : []),
    // Купленное в каталоге — поставить заново в любую сборку. На сервер платное не ставится.
    ...(server
      ? []
      : [
          {
            id: 'favorites',
            label: t('Избранное'),
            node: <FavoritesPane onOpenPack={(slug) => openPack?.(slug)} onBrowse={() => pick('mods')} />,
            px: 'star',
            tint: 'var(--m-rarity-legendary)',
            count: starCount,
          },
        ]),
    ...(server ? [] : [{ id: 'purchases', label: t('Покупки'), node: <PurchasesPane onOpenPack={(slug) => openPack?.(slug)} />, px: 'wallet', tint: 'var(--m-sec-purchases)' }]),
  ]
  const ctx = useMemo(() => ({ store, target }), [store, target])
  const offline = useOffline()
  const item = useItem((s) => s.cur)
  // Товар открывается страницей поверх окна, и лента под ним не меняется; скин — по-прежнему на месте ленты.
  const covered = item?.kind === 'skin'
  // Страница материала открывается сверху, «Назад» возвращает ленту на то же место.
  const feedY = useRef(0)
  const hadItem = useRef(false)
  // До отрисовки: страница складывается обратно в плитку, и плитка к этому мигу уже на своём месте.
  useLayoutEffect(() => {
    if (covered === hadItem.current) return
    const sc = scroller(document.querySelector('.mr-cat'))
    if (covered) feedY.current = sc ? sc.scrollTop : 0
    if (sc) sc.scrollTop = covered ? 0 : feedY.current
    hadItem.current = covered
  }, [covered])
  // Ушли из каталога или вошли в него снаружи — страница материала закрывается.
  useEffect(() => () => dropItem(), [])
  useEffect(() => {
    if (useItem.getState().cur) dropItem()
  }, [seq, section])

  // Вход снаружи («Все» у полки, плитка категории, «Добавить» в сборке): раздел
  // и сужение под сборку берутся из `useMods`, как их выставил вход. Только при
  // новом входе (seq): возврат со страницы сборки (Arcania) — лента как была, с
  // прокруткой; раньше сюда подмешивалась версия и ядро выбранной сборки (владелец
  // 10.10.2026: вышел из Arcania — а там «1.21.11 · Fabric»). Первый заход — «Сборки».
  useEffect(() => {
    if (server) {
      const st = useServerSite.getState()
      if (!tabs.some((t) => t.slug === st.section)) st.setSection(tabs[0]!.slug)
      else if (!st.page) void st.load()
      return
    }
    const fresh = appliedSeq !== seq
    if (!fresh && appliedContent === !!content) {
      const st = useSite.getState()
      if (!st.page && !st.busy) void st.load()
      const y = backTop
      backTop = null
      if (y !== null)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const sc = scroller(document.querySelector('.mr-cat'))
            if (sc) sc.scrollTop = y
          }),
        )
      return
    }
    const firstVisit = appliedSeq < 0 && seq === 0
    appliedSeq = seq
    appliedContent = !!content
    backTop = null
    // Вход в каталог снаружи («Каталог» сверху, «Добавить» в сборке) — лента сверху и без
    // открытой когда-то страницы материала: иначе каталог открывался «где-то с пизды» —
    // там, докуда долистали другой экран (владелец 12.10.2026).
    dropItem()
    toTop()
    const m = useMods.getState()
    // «Каталог» открывается на сборках модов, не на ленте «всего подряд» (владелец 16.12.2026, 99.0.5).
    let sec = firstVisit || (m.modTab === 'all' && !content) ? sectionBySlug('modpacks') : sectionByKind(m.modTab)
    if (content && sec.kind === 'modpack') sec = sectionBySlug('mods')
    const st = useSite.getState()
    const scope = firstVisit
      ? { version: null, loader: null }
      : {
          version: m.fVer !== ANY_VERSION && m.fVer ? m.fVer : null,
          loader: sec.loaderAxis && sec.kind !== 'shader' && m.fLoader !== ANY_LOADER && m.fLoader ? m.fLoader : null,
        }
    const clean = !st.category && !st.q && !st.use && !st.price && st.access === 'all' && st.sort === 'recommended'
    const typed = useHubTab.getState().typed
    if (typed) {
      useHubTab.setState({ typed: '' })
      st.setSection(sec.slug)
      useSite.getState().patch({ ...scope, q: typed })
    } else if (st.section !== sec.slug || !st.page || !clean || (sec.kind === 'modpack' && (st.version || st.loader))) {
      st.setSection(sec.slug)
      if (scope.version || scope.loader) useSite.getState().patch(scope)
    } else if ((scope.version || scope.loader) && (scope.version !== st.version || scope.loader !== st.loader)) st.patch(scope)
    else if (!st.busy) void st.load()
  }, [seq, content, server])

  const sec = sectionBySlug(section)
  // Своя сборка (Arcania) открывается страницей хаба — каталог при этом снимается.
  // Запоминаем прокрутку, чтобы «Назад» вернул ленту на то же место.
  const openPackRef = useRef(onOpenPack)
  openPackRef.current = onOpenPack
  // Один и тот же адрес на всю жизнь экрана: от него зависит memo карточек ленты.
  const openPackStable = useMemo(
    () => (slug: string) => {
      const sc = scroller(document.querySelector('.mr-cat'))
      const top = sc ? sc.scrollTop : 0
      const ok = openPackRef.current?.(slug)
      if (ok !== false) backTop = top
      return ok
    },
    [],
  )
  const openPack = onOpenPack ? openPackStable : undefined
  // Next frame: by then the entry above has dropped the old page and switched the section.
  useEffect(() => {
    if (server || content) return
    const id = requestAnimationFrame(() => {
      const it = takeEntryItem(section)
      if (!it || (it.card.launcherOnly && openPackRef.current && openPackStable(it.card.slug) !== false)) return
      openItem(it)
    })
    return () => cancelAnimationFrame(id)
  }, [seq, section, server, content])
  const ownTab = own ? extras.find((x) => x.id === own) || null : null
  const extraBtn = (x: ExtraTab) => (
    <button
      key={x.id}
      className={'seg' + (own === x.id ? ' on' : '')}
      aria-current={own === x.id ? 'page' : undefined}
      data-track={'cat_' + x.id}
      onClick={() => pickOwn(x.id)}
    >
      <span className="mr-tab-art" aria-hidden="true">
        {GROUP_ART[x.id] ? <PxArt name={GROUP_ART[x.id]!} size={32} glint={false} /> : x.px ? <PxIcon name={x.px} size={20} /> : null}
      </span>
      <span className="mr-tab-label">{x.label}</span>
      {x.count ? <span className="mr-tab-n">{x.count}</span> : null}
    </button>
  )
  // Новая вкладка — с самого верха (владелец 10.10.2026: «перекидывает туда, где я был,
  // а верхнюю часть не видно»).
  // Перед ближайшим кадром и ещё раз после отрисовки новой вкладки: прямо в нажатии прокрутка заставляла считать раскладку всего каталога.
  const toTop = () => {
    const run = () => {
      const el = document.querySelector<HTMLElement>('.mr-cat')
      const box = el && scrollRootOf(el)
      if (box) box.scrollTop = 0
    }
    requestAnimationFrame(() => (run(), requestAnimationFrame(run)))
  }
  const pickOwn = (id: string) => {
    dropItem()
    setOwn(id)
    toTop()
  }
  const pick = (slug: string) => {
    dropItem()
    setOwn(null)
    if (slug !== section) store.getState().setSection(slug as SiteSection['slug'])
    toTop()
  }
  // Карт в каталоге Millida может не быть (раздел наполняется) — тогда, как и
  // раньше, лента CurseForge. Любой фильтр или поиск — уже ответ каталога.
  const mapsEmpty = store((s) => s.section === 'maps' && s.page > 0 && !s.items.length && !s.q.trim() && !activeFilters(s))
  const grouped = !server && !content
  const listing = !ownTab && sec.source === 'listing' && !(sec.kind === 'world' && mapsEmpty)
  useListShade('playhub', grouped && !listing)
  const body = ownTab ? (
    ownTab.node
  ) : sec.kind === 'world' && server ? (
    <HostMapsPane narrow={narrow} />
  ) : sec.kind === 'world' && mapsEmpty ? (
    <MapsPane narrow={narrow} />
  ) : sec.source === 'skins' ? (
    <SkinsPane />
  ) : sec.slug === 'capes' ? (
    <CapesPane />
  ) : sec.source === 'site' ? (
    <SitePane slug={sec.slug as 'seeds' | 'heads' | 'capes'} />
  ) : (
    <SectionPane key={sec.slug} sec={sec} narrow={narrow} staged={grouped} onOpenPack={openPack} />
  )
  return (
    <CatalogCtx.Provider value={ctx}>
      <div className={'mr-cat' + (server ? ' is-server' : '') + (grouped ? ' has-head' : '') + (grouped && !covered ? ' has-side' : '')} id={server ? undefined : 's-mods'} data-section={section} data-src={server ? 'hosting_catalog' : 'catalog'}>
        {grouped ? null : (
          <nav className="segs mr-types" aria-label={t('Разделы каталога')}>
            {extras.filter((x) => x.first).map(extraBtn)}
            {tabs.map((tab) => (
              <button
                key={tab.slug}
                className={'seg' + (!own && tab.slug === section ? ' on' : '')}
                aria-current={!own && tab.slug === section ? 'page' : undefined}
                data-track={'cat_' + tab.slug}
                onClick={() => pick(tab.slug)}
              >
                {tab.title}
              </button>
            ))}
            {extras.filter((x) => !x.first).map(extraBtn)}
          </nav>
        )}
        {grouped && !covered ? (
          <CatalogSide
            section={section}
            sections={HEAD_SECTIONS}
            own={own}
            extras={extras}
            onPick={pick}
            onOwn={pickOwn}
            onPublish={() => openExt(PUBLISH_URL + '?type=' + encodeURIComponent(section))}
          />
        ) : null}
        <div className="mr-cat-main">
        {!covered && !server && (ownTab ? ownTab.id !== 'servers' : buildBound(sec)) ? <ForBuild sec={sec} /> : null}
        {offline ? (
          <div className="cat-offline" role="status">
            <Icon id="i-alert" />
            {t('Нет сети — картинки и свежие данные появятся, когда она вернётся')}
          </div>
        ) : null}
        {/* Карточка — окном поверх каталога (владелец 15.12.2026): лента, фильтры и место прокрутки под ней не трогаются. */}
        {/* Карточка — страницей, как в PS Store (владелец 16.12.2026: «попапом некрасиво»); лента под ней не размонтируется. */}
        {item ? <ItemPage it={item} /> : null}
        <Under className="mr-cat-body" off={covered}>
          {body}
        </Under>
        </div>
      </div>
    </CatalogCtx.Provider>
  )
}

function useOffline(): boolean {
  const [off, setOff] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  useEffect(() => {
    const up = () => setOff(false)
    const down = () => setOff(true)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return off
}

const BUILD: CatalogTarget = { kind: 'build' }

/** Разделы вкладки «Каталог» — чипами, как на сайте. */
const HEAD_SECTIONS: SiteSection[] = (['modpacks', 'mods', 'texture-packs', 'shaders', 'maps', 'plugins', 'data-packs'] as const).map((x) => sectionBySlug(x))

/** Where an author publishes on the site; `type` opens the form for the section the player is in. */
const PUBLISH_URL = 'https://millida.net/zagruzit'

/** Какой вход в каталог уже применён (useHubTab.seq); -1 — каталог ещё не открывали. */
let appliedSeq = -1
let appliedContent = false
/** Прокрутка ленты перед уходом на страницу сборки хаба — вернуть по «Назад». */
let backTop: number | null = null
