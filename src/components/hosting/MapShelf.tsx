import { useEffect, useMemo, useState } from 'react'
import { useServerButton } from '../catalog/SiteRow'
import { CatalogCtx } from '../catalog/target'
import { useSite } from '../catalog/siteStore'
import { loadFacets, loadListing, displayName, categoryLabel, isJavaCard, sectionBySlug } from '../catalog/site'
import type { SiteCard } from '../catalog/site'
import type { CatalogTarget } from '../catalog/target'
import { Fallback } from '../catalog/SiteRow'
import { useT } from '../../i18n'
import '../../styles/pixel/hosting-maps.css'

/** Порядок вкладок: что нашлось в каталоге карт из этого списка — показываем; «Все» всегда первая. */
const CATS = ['приключения', 'паркур', 'мини-игры', 'творчество', 'постройки', 'выживание']

function MapCard({ card }: { card: SiteCard }) {
  const sec = sectionBySlug('maps')
  const [bad, setBad] = useState(false)
  const btn = useServerButton(card, sec, useT()('Поставить'))
  const art = bad ? null : card.cover || card.icon
  const name = displayName(card.title)
  return (
    <article className="ms-card">
      <span className="ms-art">
        {art ? <img src={art} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(true)} /> : <Fallback slug={card.slug} section="maps" title={name} />}
      </span>
      <b className="ms-name">{name}</b>
      <span className="ms-act">{btn}</span>
    </article>
  )
}

/** «Поставить карту»: сетка обложек, вкладки-категории, на карточке название и одна кнопка. */
export function MapShelf({ target }: { target: CatalogTarget }) {
  const t = useT()
  const [cats, setCats] = useState<string[]>([])
  const [cat, setCat] = useState<string | null>(null)
  const [items, setItems] = useState<SiteCard[] | null>(null)
  const [failed, setFailed] = useState(false)
  const ctx = useMemo(() => ({ store: useSite, target }), [target])
  useEffect(() => {
    let alive = true
    loadFacets('maps')
      .then((f) => {
        if (!alive) return
        const have = new Set(f.categories.map((c) => c.value.toLowerCase()))
        setCats(CATS.filter((c) => have.has(c)))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    let alive = true
    setItems(null)
    setFailed(false)
    loadListing({ section: 'maps', category: cat, sort: 'popular', page: 1, perPage: 24 })
      .then((r) => alive && setItems(r.items.filter(isJavaCard)))
      .catch(() => alive && (setItems([]), setFailed(true)))
    return () => {
      alive = false
    }
  }, [cat])
  return (
    <CatalogCtx.Provider value={ctx}>
      <div className="ms">
        <div className="ms-tabs" role="tablist" aria-label={t('Карты')}>
          {[null, ...cats].map((c) => (
            <button key={c || 'all'} role="tab" aria-selected={cat === c} className={'ms-tab' + (cat === c ? ' on' : '')} data-track="map_cat" onClick={() => setCat(c)}>
              {c ? categoryLabel(c) : t('Все')}
            </button>
          ))}
        </div>
        <div className="ms-grid" aria-busy={items === null}>
          {items === null
            ? Array.from({ length: 8 }, (_, i) => <span key={i} className="skel ms-skel" />)
            : items.map((c) => <MapCard key={c.slug} card={c} />)}
        </div>
        {items && !items.length ? <p className="ms-empty">{failed ? t('Каталог карт не ответил') : t('Ничего не нашлось')}</p> : null}
      </div>
    </CatalogCtx.Provider>
  )
}
