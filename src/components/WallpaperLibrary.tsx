import { StagePage } from '../stage/StagePage'
import { useStageItem } from '../stage/store'
import { NEWEST, coverScene, versionScene } from '../lib/sceneArt'
import { EmptyState } from './v8/EmptyState'
import { LoadFail } from './loadfail/LoadFail'
import { Tabs } from './v8/Tabs'
import { useEffect, useRef, useState } from 'react'
import { convertFileSrc } from '../ipc/commands'
import { apiErrorText } from '../lib/apiError'
import { showLogin } from '../lib/session'
import { useHasMillida } from '../state/auth'
import { fetchLibrary, fetchMine, installFromLibrary, publishOwn, removeOwn, toggleLike } from '../lib/wallpaperLib'
import { NAME_MAX, countText, draftName, statusText, type OwnWallpaper, type WallpaperCard } from '../lib/wallpaperLibFormat'
import { useLocale, useT } from '../i18n'
import { Icon } from './Icon'
import { closeWallpaperLibrary, useWallpaperLibrary, type LibrarySort, type LibraryTab } from './wallpaperLibStore'
import '../styles/pixel/mcnews.css'
import '../styles/pixel/wplib.css'
import './rooms/rooms-stage.css'

type Load<T> = { state: 'loading' } | { state: 'error'; text: string } | ({ state: 'ready' } & T)

const SEARCH_DELAY_MS = 300
const SKELETONS = [0, 1, 2, 3, 4, 5]

export function WallpaperLibrary() {
  const t = useT()
  const locale = useLocale()
  const open = useWallpaperLibrary((s) => s.open)
  const tab = useWallpaperLibrary((s) => s.tab)
  const draft = useWallpaperLibrary((s) => s.draft)

  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [list, setList] = useState<Load<{ items: WallpaperCard[]; total: number }>>({ state: 'loading' })
  const [more, setMore] = useState(false)
  const [mine, setMine] = useState<Load<{ items: OwnWallpaper[] }>>({ state: 'loading' })
  const [installing, setInstalling] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [publishing, setPublishing] = useState(false)
  const listSeq = useRef(0)
  const mineSeq = useRef(0)
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Фон, в который провалились: он сам во всё окно, под ним имя и «Поставить». */
  const [seen, setSeen] = useState<string | null>(null)

  const loadList = (sort: LibrarySort, text: string) => {
    const seq = ++listSeq.current
    setList({ state: 'loading' })
    setMore(false)
    fetchLibrary(sort, text, 0)
      .then((page) => {
        if (seq === listSeq.current) setList({ state: 'ready', items: page.items ?? [], total: page.total ?? 0 })
      })
      .catch((e) => {
        if (seq === listSeq.current) setList({ state: 'error', text: apiErrorText(e, t('Библиотека не загрузилась — повтори через минуту')) })
      })
  }

  const loadMore = (sort: LibrarySort) => {
    if (list.state !== 'ready') return
    const seq = listSeq.current
    setMore(true)
    fetchLibrary(sort, query, list.items.length)
      .then((page) => {
        if (seq !== listSeq.current) return
        setList((prev) => {
          if (prev.state !== 'ready') return prev
          const known = new Set(prev.items.map((c) => c.id))
          return { state: 'ready', items: [...prev.items, ...(page.items ?? []).filter((c) => !known.has(c.id))], total: page.total ?? prev.total }
        })
      })
      .catch((e) => {
        if (seq === listSeq.current) setList({ state: 'error', text: apiErrorText(e, t('Библиотека не загрузилась — повтори через минуту')) })
      })
      .finally(() => {
        if (seq === listSeq.current) setMore(false)
      })
  }

  const loadMine = () => {
    const seq = ++mineSeq.current
    setMine({ state: 'loading' })
    fetchMine()
      .then((items) => {
        if (seq === mineSeq.current) setMine({ state: 'ready', items: Array.isArray(items) ? items : [] })
      })
      .catch((e) => {
        if (seq === mineSeq.current) setMine({ state: 'error', text: apiErrorText(e, t('Твои фоны не загрузились — повтори через минуту')) })
      })
  }

  const signedIn = useHasMillida()

  useEffect(() => {
    if (!open) return
    if (tab === 'mine') {
      if (signedIn) loadMine()
    } else loadList(tab, query)
  }, [open, tab, query, signedIn])

  useEffect(() => {
    if (!open) setSeen(null)
    if (open) setName(draftName(draft?.name))
  }, [open, draft])

  useEffect(() => () => clearTimeout(searchTimer.current), [])


  if (!open) return null

  const patchCard = (id: string, patch: Partial<WallpaperCard>) =>
    setList((prev) => (prev.state === 'ready' ? { ...prev, items: prev.items.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : prev))

  const like = (card: WallpaperCard) => {
    void toggleLike(card).then((r) => {
      if (r) patchCard(card.id, r)
    })
  }

  const install = (card: WallpaperCard) => {
    if (installing) return
    setInstalling(card.id)
    void installFromLibrary(card)
      .then((downloads) => {
        if (downloads !== null) patchCard(card.id, { downloads })
      })
      .finally(() => setInstalling(null))
  }

  const publish = () => {
    if (!draft || publishing || !name.trim()) return
    setPublishing(true)
    void publishOwn(draft.path, name)
      .then((ok) => {
        if (!ok) return
        useWallpaperLibrary.setState({ draft: null })
        loadMine()
      })
      .finally(() => setPublishing(false))
  }

  const remove = (w: OwnWallpaper) => {
    void removeOwn(w).then((ok) => {
      if (ok) setMine((prev) => (prev.state === 'ready' ? { ...prev, items: prev.items.filter((x) => x.id !== w.id) } : prev))
    })
  }

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => setQuery(value.trim()), SEARCH_DELAY_MS)
  }

  const tabs: [LibraryTab, string][] = [
    ['popular', t('Популярные')],
    ['new', t('Новые')],
    ['liked', t('Любимые')],
    ['mine', t('Мои')],
  ]

  const libraryView =
    list.state === 'loading' ? (
      <div className="nws-grid" aria-busy="true">
        {SKELETONS.map((i) => (
          <span key={i} className="nws-tile skel" />
        ))}
      </div>
    ) : list.state === 'error' ? (
      <div data-err={list.text}>
        <LoadFail shape="page" retryKey="wallpapers" onRetry={() => tab !== 'mine' && loadList(tab, query)} />
      </div>
    ) : list.items.length ? (
      <>
        <div className="nws-grid">
          {list.items.map((c) => (
            <WallTile key={c.id} c={c} likes={countText(c.likes, locale)} onOpen={() => setSeen(c.id)} />
          ))}
        </div>
        {list.items.length < list.total && tab !== 'mine' ? (
          <button className="btn md secondary wplib-more" disabled={more} onClick={() => loadMore(tab)}>
            {t('Показать ещё')}
          </button>
        ) : null}
      </>
    ) : (
      <EmptyState icon="i-image" title={query ? t('Ничего не нашли') : t('Фонов пока нет')} />
    )

  const draftView = draft ? (
    <form
      className="wplib-draft"
      onSubmit={(e) => {
        e.preventDefault()
        publish()
      }}
    >
      <div className="wplib-thumb">
        <img src={convertFileSrc(draft.path)} alt="" />
      </div>
      <div className="wplib-draft-body">
        <div className="input sm">
          <input
            value={name}
            maxLength={NAME_MAX}
            placeholder={t('Название')}
            aria-label={t('Название')}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="wplib-draft-acts">
          <button type="submit" className="btn sm primary" disabled={publishing || !name.trim()}>
            {publishing ? t('Отправляем…') : t('Опубликовать')}
          </button>
          <button type="button" className="btn sm ghost" onClick={() => useWallpaperLibrary.setState({ draft: null })}>
            {t('Отмена')}
          </button>
        </div>
      </div>
    </form>
  ) : null

  const mineView = !signedIn ? (
    <div className="wplib-state">
      <span>{t('Войди в Millida, чтобы публиковать фоны')}</span>
      <button
        className="btn sm primary"
        onClick={() => {
          closeWallpaperLibrary()
          showLogin()
        }}
      >
        {t('Войти')}
      </button>
    </div>
  ) : (
    <>
      {draftView}
      {mine.state === 'loading' ? (
        <div className="wplib-rows" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="wplib-row skel" />
          ))}
        </div>
      ) : mine.state === 'error' ? (
        <div className="wplib-state">
          <span>{mine.text}</span>
          <button className="btn sm secondary" onClick={loadMine}>
            {t('Повторить')}
          </button>
        </div>
      ) : mine.items.length ? (
        <div className="wplib-rows">
          {mine.items.map((w) => (
            <div key={w.id} className="wplib-row">
              <div className="wplib-thumb">
                <img src={w.thumbUrl} alt="" loading="lazy" decoding="async" />
              </div>
              <div className="wplib-info">
                <b className="wplib-name">{w.name}</b>
                <span className={'wplib-status ' + w.status.toLowerCase()}>{statusText(w)}</span>
              </div>
              <button className="btn sm ghost wplib-del" aria-label={t('Удалить')} onClick={() => remove(w)}>
                <Icon id="i-trash" />
              </button>
            </div>
          ))}
        </div>
      ) : draft ? null : (
        <div className="wplib-state">{t('Ты ещё не публиковал фоны')}</div>
      )}
    </>
  )

  const card = seen && list.state === 'ready' ? list.items.find((c) => c.id === seen) : undefined
  if (card)
    return (
      <StagePage
        key={card.id}
        scene={coverScene(card.imageUrl || card.thumbUrl)}
        title={card.name}
        line={
          <>
            <span>{card.author}</span>
            <span>{t('Скачиваний: {n}', { n: countText(card.downloads, locale) })}</span>
          </>
        }
        onClose={() => setSeen(null)}
        section="wallpaper"
        acts={
          <>
            <button className="btn lg secondary" aria-pressed={card.liked} aria-label={t('Нравится')} onClick={() => like(card)}>
              <Icon id={card.liked ? 'i-heart' : 'i-heart-off'} /> {countText(card.likes, locale)}
            </button>
            <button className="btn lg primary sp-play" data-autofocus disabled={installing !== null} onClick={() => install(card)}>
              <Icon id="i-check" flat /> {installing === card.id ? t('Ставим…') : t('Поставить')}
            </button>
          </>
        }
      >
        <img className="wplib-full" src={card.imageUrl || card.thumbUrl} alt="" />
      </StagePage>
    )

  return (
    <StagePage
      key="library"
      follow
      scene={list.state === 'ready' && list.items[0] ? coverScene(list.items[0].thumbUrl) : versionScene(NEWEST)}
      title={t('Библиотека фонов')}
      onClose={closeWallpaperLibrary}
      section="wallpapers"
      tabs={
        <div className="rst-bar">
          <Tabs<LibraryTab> label={t('Библиотека фонов')} value={tab} onChange={(v) => useWallpaperLibrary.setState({ tab: v })} tabs={tabs.map(([key, label]) => ({ key, label }))} />
          {tab !== 'mine' ? (
            <label className="input mr-search">
              <Icon id="i-search" />
              <input type="search" value={q} placeholder={t('Поиск')} aria-label={t('Поиск')} autoComplete="off" spellCheck={false} onChange={(e) => onSearch(e.target.value)} />
            </label>
          ) : null}
        </div>
      }
    >
      <div className="wplib">{tab === 'mine' ? mineView : libraryView}</div>
    </StagePage>
  )
}

function WallTile({ c, likes, onOpen }: { c: WallpaperCard; likes: string; onOpen: () => void }) {
  const stage = useStageItem('wall:' + c.id, { title: c.name, scene: coverScene(c.thumbUrl), enter: onOpen }, [c.id])
  return (
    <button {...stage} type="button" className="nws-tile" data-tile data-sound="open" data-track="wallpaper_open" onClick={onOpen}>
      <img src={c.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} />
      <b>{c.name}</b>
      <small className="wplib-meta">
        {c.author}
        <span>
          <Icon id={c.liked ? 'i-heart' : 'i-heart-off'} /> {likes}
        </span>
      </small>
    </button>
  )
}
