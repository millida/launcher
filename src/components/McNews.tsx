import { Icon } from './Icon'
import { EmptyState } from './v8/EmptyState'
import { LoadFail } from './loadfail/LoadFail'
import { StagePage } from '../stage/StagePage'
import { useStageItem } from '../stage/store'
import { NEWEST, versionScene, type Scene } from '../lib/sceneArt'
import { useEffect, useRef, useState } from 'react'
import { hasTauri } from '../ipc/tauri'
import { minecraftNews, openUrl, type McNews } from '../ipc/commands'
import { coreErrorText } from '../lib/coreErrors'
import { useLocale, useT } from '../i18n'
import { useMcNews } from './mcNewsStore'
import '../styles/pixel/mcnews.css'

type Load = { state: 'loading' } | { state: 'error'; text: string } | { state: 'ready'; items: McNews[] }

function newsDate(raw: string, locale: string): string {
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'long' })
}

export function McNewsModal() {
  const t = useT()
  const locale = useLocale()
  const open = useMcNews((s) => s.open)
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const seq = useRef(0)
  const [item, setItem] = useState<McNews | null>(null)

  const fetchNews = () => {
    const mine = ++seq.current
    setLoad({ state: 'loading' })
    minecraftNews()
      .then((items) => {
        if (mine === seq.current) setLoad({ state: 'ready', items })
      })
      .catch((e) => {
        if (mine === seq.current) setLoad({ state: 'error', text: coreErrorText(e) })
      })
  }

  useEffect(() => {
    if (!open) return setItem(null)
    if (hasTauri()) fetchNews()
    else setLoad({ state: 'ready', items: DEMO })
  }, [open])

  if (!open) return null
  const close = () => useMcNews.setState({ open: false })
  const first = load.state === 'ready' ? load.items.find((n) => n.image) : undefined

  if (item)
    return (
      <StagePage key={item.id} scene={sceneOf(item)} title={item.title} line={<span>{newsDate(item.date, locale)}</span>} onClose={() => setItem(null)} section="news_item"
        acts={
          item.link ? (
            <button className="btn lg primary sp-play" data-autofocus onClick={() => void openUrl(item.link!)}>
              <Icon id="i-ext" flat /> {t('Читать')}
            </button>
          ) : null
        }
      >
        <p className="nws-text">{item.text}</p>
      </StagePage>
    )

  return (
    <StagePage key="news" follow scene={first ? sceneOf(first) : versionScene(NEWEST)} title={t('Новости Minecraft')} onClose={close} section="news">
      {load.state === 'loading' ? (
        <div className="nws-grid" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="nws-tile skel" />
          ))}
        </div>
      ) : load.state === 'error' ? (
        <div data-err={load.text}>
          <LoadFail shape="page" retryKey="mcnews" onRetry={fetchNews} />
        </div>
      ) : load.items.length ? (
        <div className="nws-grid">
          {load.items.map((n) => (
            <NewsTile key={n.id} n={n} date={newsDate(n.date, locale)} onOpen={() => setItem(n)} />
          ))}
        </div>
      ) : (
        <EmptyState icon="i-list" title={t('Новостей пока нет')} />
      )}
    </StagePage>
  )
}

const sceneOf = (n: McNews): Scene => (n.image ? { src: n.image, at: '50% 40%' } : versionScene(NEWEST))

function NewsTile({ n, date, onOpen }: { n: McNews; date: string; onOpen: () => void }) {
  const stage = useStageItem('news:' + n.id, { title: n.title, scene: n.image ? sceneOf(n) : null, enter: onOpen }, [n.id])
  return (
    <button {...stage} type="button" className="nws-tile" data-tile data-sound="open" data-track="news_open" onClick={onOpen}>
      {n.image ? <img src={n.image} alt="" loading="lazy" draggable={false} /> : null}
      <b>{n.title}</b>
      <small>{date}</small>
    </button>
  )
}

/** Показ в браузере: ядра с лентой Mojang там нет. */
const DEMO: McNews[] = import.meta.env.DEV
  ? ['26.3', '26.2', '26.1.2', '1.21.11', '1.21.4', '1.21.1'].map((v, i) => ({
      id: v,
      title: ['The Copper Age', 'Chaos Cubed', 'Tiny Takeover', 'Mounts of Mayhem', 'The Garden Awakens', 'Tricky Trials'][i]!,
      text: 'Minecraft ' + v,
      date: new Date(Date.now() - i * 9 * 864e5).toISOString(),
      image: '/versions/' + v + '@2x.webp',
      link: 'https://www.minecraft.net/',
    }))
  : []
