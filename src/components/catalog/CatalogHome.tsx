import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { SiteTile, TileSkeleton } from './SiteTile'
import { loadListing, sectionBySlug } from './site'
import type { SiteCard, SiteSlug } from './site'
import { useT } from '../../i18n'

/**
 * Главная каталога — полки разделов рядами плиток, как у millida.net/katalog (`MrthHome`): у каждой «Все».
 * Порядок и состав те же, что у сайта: сборки, моды, карты, шейдеры, ресурс-паки.
 */
const SHELVES: SiteSlug[] = ['modpacks', 'mods', 'maps', 'shaders', 'texture-packs']
const PER_SHELF = 14

export function CatalogHome({ version, loader, onAll, onOpenPack }: { version: string | null; loader: string | null; onAll: (slug: SiteSlug) => void; onOpenPack?: (slug: string) => boolean | void }) {
  const t = useT()
  const [rows, setRows] = useState<Partial<Record<SiteSlug, SiteCard[]>>>({})
  const [failed, setFailed] = useState<Partial<Record<SiteSlug, boolean>>>({})
  useEffect(() => {
    let alive = true
    setRows({})
    setFailed({})
    for (const section of SHELVES)
      loadListing({ section, sort: 'recommended', page: 1, perPage: PER_SHELF, version, loader: sectionBySlug(section).loaderAxis ? loader : null })
        .then((r) => alive && setRows((x) => ({ ...x, [section]: r.items.slice(0, PER_SHELF) })))
        .catch(() => alive && setFailed((x) => ({ ...x, [section]: true })))
    return () => {
      alive = false
    }
  }, [version, loader])
  return (
    <>
      {SHELVES.map((slug) => {
        const sec = sectionBySlug(slug)
        const items = rows[slug]
        if (failed[slug] && !items) return null
        return (
          <section key={slug} className="cat-shelf" aria-label={sec.title}>
            <div className="cat-shelf-head">
              <h2>{sec.title}</h2>
              <button className="cat-shelf-all" data-track={'cat_shelf_all_' + slug} onClick={() => onAll(slug)}>
                {t('Все')}
                <Icon id="i-chev-r" />
              </button>
            </div>
            <div className="cat-strip hub-grid fy-grid">
              {items ? items.map((c, i) => <SiteTile key={c.slug} card={c} sec={sec} list={slug} pos={i} onOpenPack={onOpenPack} />) : <TileSkeleton n={8} />}
            </div>
          </section>
        )
      })}
    </>
  )
}
