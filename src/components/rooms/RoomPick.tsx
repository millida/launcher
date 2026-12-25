import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { fmtN } from '../../lib/format'
import { roomModeIcon } from '../playhub/roomModeIcon'
import { blockArt } from '../playhub/data'
import { dedupe, diversify, interleave, loadModes, miniPage, sectionPage, type Page, type PlayChoice, type PlayKind } from '../../lib/roomCatalog'

export type PickTab = 'all' | PlayKind

/** The plain world: always first, needs nothing installed. */
export const SURVIVAL_ID = 'survival'

interface Feed {
  items: PlayChoice[]
  page: number
  more: boolean
  busy: boolean
}
const EMPTY: Feed = { items: [], page: 0, more: true, busy: false }

/**
 * «Во что играем?»: one feed of everything a new server can be set up with — the plain world, server modes,
 * mini-games, maps and modpacks — as cover tiles with one line each. Tabs only filter the feed; search goes
 * to the whole hostable catalogue, and the list grows as it scrolls.
 */
export function RoomPick({ picked, onPick }: { picked: PlayChoice | null; onPick: (c: PlayChoice) => void }) {
  const t = useT()
  const [tab, setTab] = useState<PickTab>('all')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [modes, setModes] = useState<PlayChoice[] | null>(null)
  const [feeds, setFeeds] = useState<Record<'mini' | 'maps' | 'pack', Feed>>({ mini: EMPTY, maps: EMPTY, pack: EMPTY })
  const gen = useRef(0)
  const [refill, setRefill] = useState<Partial<Record<'mini' | 'maps' | 'pack', number>>>({})

  const survival: PlayChoice = useMemo(
    () => ({ kind: 'survival', id: SURVIVAL_ID, title: t('Стандартный мир'), line: t('Обычный Майнкрафт: строим и выживаем вместе'), cover: null, art: 'Выживание', versions: null }),
    [t],
  )

  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), q ? 350 : 0)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    let live = true
    loadModes()
      .then((l) => live && setModes(l))
      .catch(() => live && setModes([]))
    return () => {
      live = false
    }
  }, [])

  const fetchers: Record<'mini' | 'maps' | 'pack', (page: number) => Promise<Page>> = {
    mini: (page) => miniPage(query, page),
    maps: (page) => sectionPage('maps', 'maps', query, page),
    pack: (page) => sectionPage('modpacks', 'pack', query, page),
  }
  const grow = (keys: ('mini' | 'maps' | 'pack')[], fresh: boolean) => {
    const g = gen.current
    setFeeds((f) => {
      const next = { ...f }
      for (const k of keys) next[k] = { ...(fresh ? EMPTY : f[k]), busy: true }
      return next
    })
    for (const k of keys) {
      const page = fresh ? 1 : feeds[k].page + 1
      fetchers[k](page)
        .then((r) => {
          if (g !== gen.current) return
          setFeeds((f) => ({ ...f, [k]: { items: dedupe(fresh ? [] : f[k].items, r.items), page, more: r.more, busy: false } }))
          // A page that the other kinds ate (16 map cards, 6 of them maps) reads as «there are no maps»: fill up to 12.
          const shown = r.items.filter((c) => (k === 'maps' ? c.kind === 'maps' : true)).length
          if (r.more && page < 3 && shown < 12) setRefill((n) => ({ ...n, [k]: page }))
        })
        .catch(() => g === gen.current && setFeeds((f) => ({ ...f, [k]: { ...f[k], more: false, busy: false } })))
    }
  }
  // A new search starts every list over.
  useEffect(() => {
    gen.current++
    grow(['mini', 'maps', 'pack'], true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  useEffect(() => {
    const keys = (Object.keys(refill) as ('mini' | 'maps' | 'pack')[]).filter((k) => refill[k] === feeds[k].page && !feeds[k].busy)
    if (keys.length) grow(keys, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refill])
  /** Названия и строки режимов — переводимые тексты интерфейса, а не карточки каталога. */
  const modeText: Record<string, [string, string]> = {
    'mode/oneblock': ['OneBlock', t('Один блок под ногами — из него весь мир')],
    'mode/skyblock': ['SkyBlock', t('Остров в пустоте и ресурсы по крупице')],
    'mode/bedwars': ['BedWars', t('Защити кровать, сломай чужие')],
    'mode/anarchy': [t('Анархия'), t('Без правил, привата и админов')],
    'mode/lifesteal': ['Lifesteal', t('Убил — забрал сердце, умер — потерял')],
  }
  const localModes = (modes || []).map((m) => (modeText[m.id] ? { ...m, title: modeText[m.id]![0], line: modeText[m.id]![1] } : m))
  const match = (c: PlayChoice) => !query || (c.title + ' ' + c.line).toLowerCase().includes(query.toLowerCase())
  const list: PlayChoice[] =
    tab === 'survival' ? [survival]
    : tab === 'modes' ? localModes.filter(match)
    : tab === 'maps' ? diversify(feeds.maps.items.filter((c) => c.kind === 'maps'))
    : tab === 'mini' ? diversify(dedupe(feeds.mini.items, feeds.maps.items.filter((c) => c.kind === 'mini')))
    : tab === 'pack' ? diversify(feeds.pack.items)
    : dedupe([], [...[survival, ...localModes].filter(match), ...interleave([feeds.pack.items, diversify(feeds.maps.items), diversify(feeds.mini.items)])])
  const growing: ('mini' | 'maps' | 'pack')[] = tab === 'all' ? ['mini', 'maps', 'pack'] : tab === 'mini' || tab === 'maps' || tab === 'pack' ? [tab] : []
  const busy = growing.some((k) => feeds[k].busy) || ((tab === 'modes' || tab === 'all') && modes === null)
  const more = growing.some((k) => feeds[k].more)
  const loadMore = () => {
    if (busy || !more) return
    grow(growing.filter((k) => feeds[k].more), false)
  }

  const tabs: [PickTab, string][] = [
    ['all', t('Все')],
    ['survival', t('Выживание')],
    ['modes', t('Режимы')],
    ['mini', t('Мини-игры')],
    ['maps', t('Карты')],
    ['pack', t('Сборки')],
  ]
  const kindLabel = (k: PlayKind) => (k === 'survival' ? t('Выживание') : k === 'modes' ? t('Режим') : k === 'mini' ? t('Мини-игра') : k === 'maps' ? t('Карта') : t('Сборка'))

  return (
    <>
      <div className="rmw-find">
        <div className="segs" role="tablist" aria-label={t('Во что играем?')}>
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" className={'seg' + (tab === k ? ' on' : '')} aria-selected={tab === k} data-track="rooms_wizard_tab" onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="input rt-find">
          <Icon id="i-search" />
          <input value={q} placeholder={t('Поиск по каталогу')} maxLength={48} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div
        className="rmw-cards"
        role="listbox"
        aria-label={t('Во что играем?')}
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 320) loadMore()
        }}
      >
        {list.map((c) => (
          <button key={c.id} role="option" aria-selected={picked?.id === c.id} className={'rmw-card' + (picked?.id === c.id ? ' on' : '')} data-track="rooms_wizard_pick" onClick={() => onPick(c)}>
            <Cover c={c} />
            <span className="rmw-card-kind">{kindLabel(c.kind)}</span>
            <span className="rmw-card-text">
              <b>{c.title}</b>
              <i>{c.line || ' '}</i>
              {c.downloads ? (
                <em>
                  <Icon id="i-download" />
                  {fmtN(c.downloads)}
                </em>
              ) : null}
            </span>
          </button>
        ))}
        {busy ? [0, 1, 2, 3].map((i) => <div key={'s' + i} className="rmw-card rooms-skel" aria-hidden="true" />) : null}
        {!busy && !list.length ? (
          <div className="rooms-empty">
            <b>{t('Ничего не найдено')}</b>
          </div>
        ) : null}
        {!busy && more && growing.length ? (
          <button className="btn md secondary rmw-more" onClick={loadMore}>
            {t('Показать ещё')}
          </button>
        ) : null}
      </div>
    </>
  )
}

/** Catalogue cover when there is one; otherwise the bright mode mosaic with its pixel icon. */
function Cover({ c }: { c: PlayChoice }) {
  const [broken, setBroken] = useState(false)
  if (c.cover && !broken) return <img className="rmw-card-cover" src={c.cover} alt="" loading="lazy" onError={() => setBroken(true)} />
  const art = roomModeIcon(c.art || c.title, c.kind === 'mini' ? 'minigame' : c.kind === 'pack' ? 'build' : 'server')
  if (!art) return <img className="rmw-card-cover px" src={blockArt(2)} alt="" />
  return (
    <span className="rmw-card-cover rmw-mode" style={{ backgroundColor: art.color, backgroundImage: 'url(' + art.bg + ')' }}>
      <img src={art.icon} alt="" />
    </span>
  )
}
