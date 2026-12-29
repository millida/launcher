import { useGridCols } from '../../lib/useGridCols'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadListing } from '../catalog/site'
import type { SiteCard } from '../catalog/site'
import { blockArt } from './data'
import { blockFor } from '../catalog/itemView'
import { useT } from '../../i18n'
import '../../styles/16-hub-tiles.css'

const PER_PAGE = 48
const DEMO_PAGE_MS = 650


/** Демо без API (превью в браузере): страницы карт из блоков, подгружаются так же, с задержкой; видно по метке «Демо». */
function demoPage(page: number): SiteCard[] {
  return Array.from({ length: PER_PAGE }, (_, i) => {
    const n = (page - 1) * PER_PAGE + i + 1
    return {
      slug: 'demo-map-' + n,
      section: 'maps',
      title: 'Карта ' + n,
      summary: '',
      cover: blockArt(blockFor('demo-map-' + n)),
      icon: null,
      side: null,
      author: null,
      downloads: null,
      loaders: [],
      versions: [],
      demo: true,
    } as unknown as SiteCard
  })
}

/**
 * «Карты на прохождение» — бесконечная лента плиток вниз: страницы каталога карт подгружаются, когда лента подходит к краю
 * экрана, на месте новой порции — скелетоны. Каждая порция — отдельная сетка с `content-visibility`, поэтому длинная лента не тормозит.
 */
export default function HubMapsFeed({ on, onItem }: { on: boolean; onItem: (section: string, card: SiteCard) => void }) {
  const t = useT()
  const [pages, setPages] = useState<SiteCard[][]>([])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [tick, setTick] = useState(0)
  const demo = useRef(false)
  const next = useRef(1)
  const total = useRef(Infinity)
  const sentinel = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const [grid, base] = useGridCols<HTMLDivElement>()
  const box = useCallback(
    (el: HTMLDivElement | null) => {
      root.current = el
      grid(el)
    },
    [grid],
  )
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const load = useCallback(() => {
    if (busy || done) return
    setBusy(true)
    const page = next.current
    const add = (cards: SiteCard[]) => {
      if (!alive.current) return
      next.current = page + 1
      setPages((p) => [...p, cards])
      setBusy(false)
    }
    if (demo.current) {
      window.setTimeout(() => add(demoPage(page)), DEMO_PAGE_MS)
      return
    }
    loadListing({ section: 'maps', page, perPage: PER_PAGE })
      .then((r) => {
        if (!alive.current) return
        total.current = r.total
        const cards = r.items || []
        if (!cards.length && page * PER_PAGE >= r.total) {
          setDone(true)
          setBusy(false)
          return
        }
        add(cards)
        if (page >= r.pages) setDone(true)
      })
      .catch(() => {
        if (!alive.current) return
        // нет API (превью без сети): честная демо-лента, чтобы подгрузку можно было потрогать
        if (page === 1) {
          demo.current = true
          window.setTimeout(() => add(demoPage(1)), DEMO_PAGE_MS)
        } else {
          // сбой сети не конец ленты: через пару секунд пробуем ту же порцию снова
          setBusy(false)
          window.setTimeout(() => alive.current && setTick((n) => n + 1), 2500)
        }
      })
  }, [busy, done])

  // догрузка: сторож у нижнего края ленты, за два экрана до него
  useEffect(() => {
    const el = sentinel.current
    if (!on || !el) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && load(), { rootMargin: '0px 0px ' + Math.round(window.innerHeight * 3) + 'px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [on, load, pages.length, busy, tick])

  const flat = pages.flat()
  // карты крупнее: на колонку меньше, первая карта — витрина на две клетки
  const cols = Math.max(2, base - 1)
  // скелетоны — в той же сетке: добивают последнюю строку и ещё две, так что порция приходит на их место без сдвига
  const skel = busy || (!pages.length && !done) ? ((cols - ((flat.length + (flat.length ? 1 : 0)) % cols)) % cols) + cols * 2 : 0
  return (
    <div
      ref={box}
      className="mf"
      data-section="maps_feed"
      data-src="hub_card"
    >
      <div className="hub-grid mf-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {flat.map((c, i) => (
          <button
            key={c.slug + ':' + i}
            className={'ph-card fy-card' + (i === 0 ? ' mf-hero' : '')}
            data-sound="open"
            data-kind="map"
            data-id={c.slug}
            data-pos={i}
            onClick={() => onItem('maps', c)}
          >
            <span className="ph-card-art">
              <img
                src={c.cover || c.icon || blockArt(blockFor(c.slug))}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
                className={c.cover || c.icon ? undefined : 'mf-stub'}
                onError={(e) => {
                  // нет обложки или она не загрузилась — заглушка из блока, а не дыра
                  const el = e.currentTarget
                  if (el.dataset.stub) return
                  el.dataset.stub = '1'
                  el.classList.add('mf-stub')
                  el.src = blockArt(blockFor(c.slug))
                }}
              />
              <span className="ph-card-tag">{(c as unknown as { demo?: boolean }).demo ? t('Демо') : t('Карта')}</span>
            </span>
            <span className="ph-card-body">
              <b>{c.title}</b>
              <span className="ph-card-meta">{c.author || c.versions?.[0] || t('Карта')}</span>
            </span>
          </button>
        ))}
        {Array.from({ length: skel }, (_, i) => (
          <span key={'s' + i} className="ph-card skel-card" aria-hidden="true">
            <span className="ph-card-art skel"></span>
          </span>
        ))}
      </div>
      <div ref={sentinel} className="mf-end" aria-hidden="true" />
    </div>
  )
}
