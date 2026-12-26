import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { BuildIcon } from './BuildIcon'
import { useProfiles } from '../../state/profiles'
import { openBuildSettings } from '../../state/instance'
import { openServerDetail } from '../../state/serverDetail'
import { toRatingCard } from '../../state/ratingCard'
import { loadListing, sectionBySlug, type SiteCard, type SiteSlug } from '../catalog/site'
import { CompactCtx, RowActions, useCardHit } from '../catalog/SiteRow'
import { api } from '../../lib/api'
import { buildIconOf, parseIcon } from '../../lib/buildIcon'
import { scoreItem, isPaletteShortcut } from '../../lib/palette'
import { fmtN } from '../../lib/format'
import { track } from '../../lib/telemetry'
import { useT } from '../../i18n'
import { serverTint } from '../catalog/itemView'
import { onlineOf } from './HubServerTiles'
import type { RatingServer } from '../../state/servers'
import type { SnapshotServer } from '../../lib/snapshot'
import type { Profile } from '../../ipc/commands'
import '../../styles/16-hub-tiles.css'
import '../../stage/search-stage.css'
import { useStageSwap } from '../../stage/HubStage'
import { useCoverScene, usePageScene, useScenes } from '../../stage/scenes'
import { NEWEST, buildScene, versionScene } from '../../lib/sceneArt'
import { useUi } from '../../state/ui'
import { stripEmoji } from '../../lib/serverName'
import { takeSearchPending } from '../../state/topbar'
import { catalogSearchTarget } from '../catalog/catalogSearch'
import { useHubTab } from './hubTab'
import { searchQ } from '../../lib/searchQuery'
import { searchVariants } from '../../lib/searchFix'

type Group = 'modpacks' | 'mods' | 'texture-packs' | 'shaders' | 'maps' | 'servers' | 'builds'
/** Порядок групп = порядок чипов и блоков в слое. */
const GROUPS: Group[] = ['modpacks', 'mods', 'texture-packs', 'shaders', 'maps', 'servers', 'builds']
type Kind = 'all' | Group
interface Row {
  id: string
  group: Group | 'popular'
  title: string
  sub: string
  img?: string | null
  tint?: string
  /** Что это такое — две строки на сцене. */
  text?: string
  version?: string
  build?: Profile
  card?: SiteCard
  section?: string
  open: () => void
}

/** Событие «открыть поиск»: его шлёт лупа в верхней полосе. */
export const OPEN_SEARCH = 'm-search-open'
export const openSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH))

const RECENT_KEY = 'm-hub-recent'
const readRecent = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 6) : []
  } catch {
    return []
  }
}
const saveRecent = (q: string) => {
  const s = q.trim()
  if (s.length < 2) return
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([s, ...readRecent().filter((x) => x !== s)].slice(0, 6)))
  } catch {
    /* хранилища нет — не страшно */
  }
}

interface OmniResult {
  q: string
  servers: SnapshotServer[]
  cards: Array<{ group: Group; section: string; card: SiteCard; via?: string }>
  /** Другая раскладка и транслит, по которым тоже искали. */
  alts: string[]
  done?: boolean
}
/** Ответы поиска за сеанс: тот же запрос повторно — без сети и без ожидания. */
const omniCache = new Map<string, OmniResult>()

const SECTIONS: Array<{ group: Group; section: SiteSlug }> = [
  { group: 'modpacks', section: 'modpacks' },
  { group: 'mods', section: 'mods' },
  { group: 'texture-packs', section: 'texture-packs' },
  { group: 'shaders', section: 'shaders' },
  { group: 'maps', section: 'maps' },
]

const serverRow = (sv: SnapshotServer, t: ReturnType<typeof useT>, group: Row['group']): Row => ({
  id: 's:' + (sv.slug || sv.ip),
  group,
  title: sv.name,
  sub: t('Сервер') + ' · ' + (sv.isOnline ? t('{n} онлайн', { n: fmtN(onlineOf(sv)) }) : t('офлайн')),
  img: sv.logo,
  tint: serverTint(sv.slug || sv.name || sv.ip),
  open: () => openServerDetail(sv),
})

/**
 * Поиск — слой на весь экран, как в PS5, Steam и Xbox: лупа в верхней полосе, «/» или Ctrl K. В центре крупное поле,
 * ниже квадратные плитки по группам: сборки, серверы, моды, каталог. Стрелки двигают по плиткам, Enter открывает, Esc закрывает.
 * Пустое поле — последние запросы и популярное.
 */
export default function HubOmni({ on, onItem, onCatalog }: { on: boolean; onItem: (section: string, card: SiteCard) => void; onCatalog: (q: string, kind?: string) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [kind, setKind] = useState<Kind>('all')
  const [recent, setRecent] = useState<string[]>([])
  const [remote, setRemote] = useState<OmniResult>({ q: '', servers: [], cards: [], alts: [] })
  const [pop, setPop] = useState<{ servers: SnapshotServer[]; cards: Array<{ section: string; card: SiteCard }> } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const gen = useRef(0)
  /** Стрелками выбрали плитку — Enter открывает её; иначе в открытом каталоге Enter ищет в его разделе. */
  const moved = useRef(false)
  const profiles = useProfiles((s) => s.profiles)
  const term = q.trim()
  const catalogHere = open && useHubTab.getState().all ? catalogSearchTarget() : null

  const show = useCallback((initial = '') => {
    setQ(initial)
    setKind('all')
    setActive(0)
    moved.current = false
    setRecent(readRecent())
    setOpen(true)
  }, [])
  const hide = useCallback(() => setOpen(false), [])

  useEffect(() => {
    const h = (e: Event) => show(String((e as CustomEvent<{ q?: string }>).detail?.q || ''))
    if (takeSearchPending()) show()
    window.addEventListener(OPEN_SEARCH, h)
    return () => window.removeEventListener(OPEN_SEARCH, h)
  }, [show])

  // «/» и Ctrl K — открыть (вместо окна быстрого поиска, пока открыта библиотека)
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      if (document.querySelector('.modal-bg.vis')) return
      if (isPaletteShortcut(e) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (open) input.current?.select()
        else show()
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [on, open, show])

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.focus())
  }, [open])

  // популярное — для пустого поля, один раз за сеанс
  useEffect(() => {
    if (!open || pop) return
    const servers = api<{ servers?: RatingServer[] }>('/rating/servers?limit=6&offset=0&sort=rating')
      .then((d) => (d.servers || []).map((s, i) => toRatingCard(s, i + 1)))
      .catch(() => [] as SnapshotServer[])
    const cards = loadListing({ section: 'modpacks', sort: 'popular', perPage: 6 })
      .then((l) => (l.items || []).slice(0, 6).map((card) => ({ section: 'modpacks', card })))
      .catch(() => [])
    void Promise.all([servers, cards]).then(([s, c]) => setPop({ servers: s, cards: c }))
  }, [open, pop])

  // сервер, моды и каталог — с сайта, с небольшой задержкой после последней буквы
  useEffect(() => {
    if (!open) return
    if (term.length < 2) {
      gen.current++
      setRemote({ q: '', servers: [], cards: [], alts: [] })
      return
    }
    const my = ++gen.current
    const hit = omniCache.get(term.toLowerCase())
    if (hit) {
      setRemote(hit)
      return
    }
    // 150 мс после последней буквы (владелец 16.12.2026: «мгновенно, без лага»); ответы — в кэш сеанса.
    const h = window.setTimeout(() => {
      // Раскладка и транслит: «ghbdtn» ищет и «привет», «borya» — и «боря».
      const alts = searchVariants(term)
      // Ответы ложатся в слой по мере прихода: медленный раздел не держит быстрые.
      const acc: OmniResult = { q: term, servers: [], cards: [], alts, done: false }
      const seen = new Set<string>()
      const push = () => {
        if (my === gen.current) setRemote({ ...acc, cards: [...acc.cards] })
      }
      const jobs: Array<Promise<void>> = [
        api<{ servers?: RatingServer[] }>('/rating/servers?' + new URLSearchParams({ limit: '6', offset: '0', sort: 'rating', search: term.slice(0, 60) }))
          .then((d) => {
            acc.servers = (d.servers || []).map((s, i) => toRatingCard(s, i + 1))
          })
          .catch(() => {})
          .then(push),
      ]
      SECTIONS.forEach((s, si) => {
        // Раскладка и транслит — только для сборок и модов, остальным хватает набранного.
        for (const qq of si < 2 ? [term, ...alts.slice(0, 2)] : [term])
          jobs.push(
            loadListing({ section: s.section, q: qq, perPage: 6 })
              .then((l) => {
                for (const card of (l.items || []).slice(0, 6)) {
                  const k = s.section + ':' + card.slug
                  if (seen.has(k)) continue
                  seen.add(k)
                  acc.cards.push({ group: s.group, section: s.section as string, card, via: qq })
                }
              })
              .catch(() => {})
              .then(push),
          )
      })
      void Promise.all(jobs).then(() => {
        acc.done = true
        if (omniCache.size > 80) omniCache.clear()
        omniCache.set(term.toLowerCase(), { ...acc })
        push()
      })
      track('catalog_search', { section: 'hub_omni', ...searchQ(term), len: term.length })
    }, 150)
    return () => window.clearTimeout(h)
  }, [term, open])

  const cardRow = useCallback(
    (section: string, card: SiteCard, group: Row['group']): Row => {
      const kindName = SECTION_NAME[section]?.(t) || ''
      const dl = card.downloads ? t('{n} загрузок', { n: fmtN(card.downloads) }) : card.author || ''
      return { id: section + ':' + card.slug, group, title: card.title, sub: [kindName, dl].filter(Boolean).join(' · '), img: card.icon || card.cover, text: card.summary ? stripEmoji(card.summary) : undefined, version: card.versions[0], card, section, open: () => onItem(section, card) }
    },
    [onItem, t],
  )

  const rows = useMemo<Row[]>(() => {
    if (!open) return []
    if (!term) return pop ? [...pop.servers.map((s) => serverRow(s, t, 'popular')), ...pop.cards.map((c) => cardRow(c.section, c.card, 'popular'))] : []
    const out: Row[] = []
    profiles
      .map((p) => ({ p, s: scoreItem({ title: p.name, words: p.version }, term) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .forEach(({ p }) =>
        out.push({ id: 'b:' + p.name, group: 'builds', title: p.name, sub: t('Сборка') + ' · ' + p.version, build: p, open: () => openBuildSettings(p.name, 'content') }),
      )
    for (const sv of remote.servers) out.push(serverRow(sv, t, 'servers'))
    for (const c of remote.cards) out.push(cardRow(c.section, c.card, c.group))
    return out
  }, [open, term, profiles, remote, pop, t, cardRow])

  const label = (g: Group): string =>
    ({ modpacks: t('Сборки модов'), mods: t('Моды'), 'texture-packs': t('Ресурспаки'), shaders: t('Шейдеры'), maps: t('Карты'), servers: t('Серверы'), builds: t('Мои сборки') })[g]
  // Блоки: в «Все» — по 4 строки с «Все результаты», в одном виде — до 12.
  const blocks: Array<{ g: Group | 'popular'; name: string; list: Row[]; more: number }> = term
    ? GROUPS.filter((g) => kind === 'all' || kind === g)
        .map((g) => {
          const all = rows.filter((x) => x.group === g)
          const cap = kind === 'all' ? 4 : 12
          return { g, name: label(g), list: all.slice(0, cap), more: all.length - Math.min(all.length, cap) }
        })
        .filter((b) => b.list.length)
    : [{ g: 'popular', name: t('Популярное'), list: rows.slice(0, 8), more: 0 }]
  const flat = blocks.flatMap((b) => b.list)
  const suggest = useMemo(() => {
    if (!term) return [] as Array<{ k: 'alt' | 'recent' | 'title'; text: string }>
    const low = term.toLowerCase()
    const out: Array<{ k: 'alt' | 'recent' | 'title'; text: string }> = []
    const seen = new Set<string>([low])
    const add = (k: 'alt' | 'recent' | 'title', text: string) => {
      const key = text.toLowerCase()
      if (!text || seen.has(key) || out.length >= 4) return
      seen.add(key)
      out.push({ k, text })
    }
    // «Возможно» — только вариант, который что-то нашёл; ничего не нашлось по набранному — первая другая раскладка.
    if (remote.q === term) {
      const hits = remote.alts.filter((a) => remote.cards.some((c) => c.via === a))
      hits.forEach((a) => add('alt', a))
      if (!hits.length && !remote.cards.some((c) => c.via === term) && remote.alts[0]) add('alt', remote.alts[0])
    }
    for (const r of readRecent()) if (r.toLowerCase().startsWith(low)) add('recent', r)
    for (const c of remote.q === term ? remote.cards : []) {
      const name = c.card.title.replace(/\s*[([].*$/, '').trim()
      if (name.toLowerCase().includes(low)) add('title', name)
    }
    return out
  }, [term, remote])
  useEffect(() => {
    setActive(0)
    moved.current = false
  }, [term, kind])

  const pick = (row: Row | undefined) => {
    if (!row) return
    saveRecent(term)
    hide()
    row.open()
  }

  const move = (d: number) => {
    moved.current = true
    setActive((i) => Math.min(Math.max(i + d, 0), Math.max(0, flat.length - 1)))
  }
  useEffect(() => {
    layer.current?.querySelector('.omni-row.on')?.scrollIntoView({ block: 'nearest' })
  }, [active, flat.length])

  if (!open) return null
  const empty = !!term && term.length >= 2 && remote.q === term && !!remote.done && !flat.length

  return createPortal(
    <div
      className="omni-layer"
      ref={layer}
      role="dialog"
      aria-modal="true"
      aria-label={t('Поиск')}
      onPointerDown={(e) => e.target === e.currentTarget && hide()}
      onWheelCapture={(e) => e.stopPropagation()}
    >
      <OmniStage row={flat[active] ?? null} onPick={() => pick(flat[active])} />
      <button className="omni-x" aria-label={t('Закрыть')} data-sound="nav" onClick={hide}>
        <Icon id="i-x" />
      </button>
      <div className="omni-col">
        <label className="omni-field">
          <Icon id="i-search" />
          <input
            ref={input}
            value={q}
            placeholder={t('Поиск')}
            maxLength={80}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                move(e.key === 'ArrowDown' ? 1 : -1)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                // Открыт каталог: поиск — в его разделе (лупа — единственный вход в поиск, владелец 15.12.2026).
                const target = useHubTab.getState().all ? catalogSearchTarget() : null
                if (target && !moved.current) {
                  saveRecent(term)
                  hide()
                  target.commit(term)
                } else if (flat[active]) pick(flat[active])
                else if (term.length >= 2) {
                  saveRecent(term)
                  hide()
                  onCatalog(term)
                }
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                hide()
              }
            }}
          />
        </label>
        {/* Открыт каталог: Enter ищет в его разделе — подсказка, куда уйдёт запрос. */}
        {catalogHere ? <div className="omni-where">{catalogHere.label} · Enter</div> : null}
        {term ? (
          <div className="omni-kinds" role="tablist" aria-label={t('Поиск')}>
            {(['all', ...GROUPS] as Kind[]).map((k) => (
              <button key={k} role="tab" aria-selected={kind === k} className={'omni-chip' + (kind === k ? ' is-on' : '')} data-track="search_kind" onClick={() => (setKind(k), input.current?.focus())}>
                {k === 'all' ? t('Все') : label(k)}
              </button>
            ))}
          </div>
        ) : null}
        {/* Подсказки с первой буквы (владелец 16.12.2026): «возможно» по раскладке и транслиту, недавнее, названия из ответа. */}
        {term && suggest.length ? (
          <div className="omni-recent omni-suggest">
            {suggest.map((x) => (
              <button key={x.k + x.text} className={'omni-chip' + (x.k === 'alt' ? ' is-alt' : '')} data-track={'search_suggest_' + x.k} onClick={() => (setQ(x.text), input.current?.focus())}>
                {x.k === 'alt' ? t('Возможно: {q}', { q: x.text }) : x.text}
              </button>
            ))}
          </div>
        ) : null}
        {!term && recent.length ? (
          <div className="omni-recent">
            <span className="omni-h">{t('Недавнее')}</span>
            {recent.map((r) => (
              <button key={r} className="omni-chip" onClick={() => (setQ(r), input.current?.focus())}>
                {r}
              </button>
            ))}
          </div>
        ) : null}
        {!term && !pop ? (
          <div className="omni-list">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="omni-row skel" />
            ))}
          </div>
        ) : null}
        {blocks.map((b) => (
          <section key={b.g} className="omni-grp">
            <div className="omni-gh">
              <h3 className="omni-h">{b.name}</h3>
              {b.more > 0 && b.g !== 'popular' ? (
                <button className="omni-all" data-track="search_all_results" onClick={() => (setKind(b.g as Group), input.current?.focus())}>
                  {t('Все результаты')}
                </button>
              ) : null}
            </div>
            <div className="omni-list">
              {b.list.map((x) => {
                const i = flat.indexOf(x)
                return <OmniRow key={x.id} x={x} on={i === active} onHover={() => i !== active && setActive(i)} onPick={() => pick(x)} term={term} />
              })}
            </div>
          </section>
        ))}
        {term && kind !== 'all' && kind !== 'servers' && kind !== 'builds' && flat.length ? (
          <button className="omni-chip is-all omni-cat" data-track="search_suggest_all" onClick={() => (saveRecent(term), hide(), onCatalog(term, sectionBySlug(kind).kind))}>
            {t('Искать «{q}» во всех разделах', { q: term })}
          </button>
        ) : null}
        {empty ? (
          <div className="omni-empty">
            <b>{t('Ничего не нашли')}</b>
            <span>{t('Попробуй короче или в другой раскладке')}</span>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

const SECTION_NAME: Record<string, (t: ReturnType<typeof useT>) => string> = {
  modpacks: (t) => t('Сборка'),
  mods: (t) => t('Мод'),
  'texture-packs': (t) => t('Ресурспак'),
  shaders: (t) => t('Шейдер'),
  maps: (t) => t('Карта'),
}

/** Совпавшие буквы — акцентом. */
function Hl({ text, term }: { text: string; term: string }) {
  const i = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="omni-mark">{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  )
}

/** Рамка постояла на строке — вещь выходит на сцену. Быстрые стрелки и мышь мимо соседей картинку не дёргают. */
const DWELL_MS = 110

/**
 * Найденное — на сцене справа: крупно, со своей картинкой во всё окно и одной главной кнопкой. Ничего не выбрано —
 * под поиском остаётся фон, с которого его открыли.
 */
function OmniStage({ row, onPick }: { row: Row | null; onPick: () => void }) {
  const t = useT()
  const [x, setX] = useState(row)
  useEffect(() => {
    if (!row || row.id === x?.id) return setX(row)
    const h = window.setTimeout(() => setX(row), x ? DWELL_MS : 0)
    return () => window.clearTimeout(h)
  }, [row])
  const profiles = useProfiles((s) => s.profiles)
  const [from] = useState(() => {
    const s = useScenes.getState()
    return s.page ?? s.by[useUi.getState().screen] ?? versionScene(NEWEST)
  })
  const art = x?.section !== 'mods' && x?.card?.cover !== x?.card?.icon ? x?.card?.cover : null
  const cover = useCoverScene(art, x?.version, true)
  const last = useRef(from)
  const scene = !x ? last.current : x.build ? buildScene(x.build.name, x.build.version, profiles) : x.card ? cover : versionScene(NEWEST)
  if (scene) last.current = scene
  usePageScene({ ...last.current, dim: true })
  const box = useStageSwap(x?.id ?? '')
  if (!x) return null
  return (
    <div className="omni-stage" key={x.id} ref={box}>
      <span className="hst-obj">
        <RowArt x={x} size={128} />
      </span>
      <h2 className="hst-t">{x.title}</h2>
      <span className="hst-m">{x.sub}</span>
      {x.text ? <p className="hst-d">{x.text}</p> : null}
      <span className="omni-go">
        {x.card && x.section ? (
          <CardAct card={x.card} section={x.section} />
        ) : (
          <button className="btn primary" data-track="search_open_picked" onClick={onPick}>
            {t('Открыть')}
          </button>
        )}
      </span>
    </div>
  )
}

function RowArt({ x, size }: { x: Row; size: number }) {
  const [bad, setBad] = useState(false)
  const art = x.build ? parseIcon(buildIconOf(x.build)) : null
  return (
    <span className="omni-art" style={x.build && art ? { backgroundColor: art.bg } : x.tint ? { backgroundColor: x.tint } : undefined}>
      {x.build ? (
        art && art.kind === 'photo' ? (
          <img src={art.src} alt="" draggable={false} />
        ) : (
          <BuildIcon icon={x.build.icon} name={x.build.name} size={size} />
        )
      ) : x.img && !bad ? (
        <img src={x.img} alt="" draggable={false} loading="lazy" onError={() => setBad(true)} />
      ) : null}
    </span>
  )
}

/** Строка: значок, название, «тип · загрузки». Кнопка одна — на сцене. */
function OmniRow({ x, on, onHover, onPick, term }: { x: Row; on: boolean; onHover: () => void; onPick: () => void; term: string }) {
  return (
    <div className={'omni-row' + (on ? ' on' : '')} role="button" tabIndex={-1} onMouseMove={onHover} onClick={onPick}>
      <RowArt x={x} size={40} />
      <span className="omni-txt">
        <b title={x.title}>
          <Hl text={x.title} term={term} />
        </b>
        <span>{x.sub}</span>
      </span>
    </div>
  )
}

function CardAct({ card, section }: { card: SiteCard; section: string }) {
  const { hit, resolve } = useCardHit(card)
  return (
    <CompactCtx.Provider value={true}>
      <RowActions card={card} sec={sectionBySlug(section)} hit={hit} resolve={resolve} />
    </CompactCtx.Provider>
  )
}
