import { useEffect, useState } from 'react'
import { Section } from '../v8/Section'
import { TileGrid } from '../v8/TileGrid'
import { SiteTile } from './SiteTile'
import { loadListing, sectionBySlug } from './site'
import type { SiteCard } from './site'
import { openHubBuild } from '../playhub/hubTab'
import { t, useT } from '../../i18n'
import { useSite } from './siteStore'
import { track } from '../../lib/telemetry'
import { openHosting } from '../../state/hostingEntry'
import { fromPrice, loadPlanViews } from '../../lib/hostingPlans'
import '../../styles/pixel/cat-main.css'

const PER_ROW = 16

/*
 * Карты на прохождение — рядами по темам (владелец 16.12.2026, 02:32: «заходишь — залипаешь — думаешь
 * "надо поиграть с друзьями" — покупаешь хостинг»). Темы — категории каталога карт (facets), у тем «на компанию»
 * на плитке «Играть с друзьями»: мастер своего сервера сразу с этой картой.
 */
const MAP_THEMES: Array<{ cat: string; title: () => string; friends?: boolean }> = [
  { cat: 'вдвоём', title: () => t('Карты с друзьями'), friends: true },
  { cat: 'pvp', title: () => 'PvP', friends: true },
  { cat: 'мини-игры', title: () => t('Мини-игры'), friends: true },
  { cat: 'паркур', title: () => t('Паркур') },
  { cat: 'хоррор', title: () => t('Хоррор'), friends: true },
  { cat: 'пазлы', title: () => t('Головоломки') },
  { cat: 'выживание', title: () => t('Выживание'), friends: true },
  { cat: 'приключения', title: () => t('Приключения') },
]

export function MapThemeRows({ onOpenPack, only }: { onOpenPack?: (slug: string) => boolean | void; only?: 'friends' | 'rest' }) {
  const [items, setItems] = useState<Record<string, SiteCard[]>>({})
  const themes = MAP_THEMES.filter((x) => !only || (only === 'friends' ? x.friends : !x.friends))
  useEffect(() => {
    let alive = true
    for (const th of themes)
      loadListing({ section: 'maps', category: th.cat, sort: 'popular', page: 1, perPage: PER_ROW })
        .then((r) => alive && setItems((x) => ({ ...x, [th.cat]: r.items.slice(0, PER_ROW) })))
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [only])
  const sec = sectionBySlug('maps')
  const open = (cat: string) => {
    openHubBuild('world')
    // Раздел «Карты» с этой темой: тема ставится после того, как раздел открылся.
    requestAnimationFrame(() => requestAnimationFrame(() => useSite.getState().patch({ category: cat })))
  }
  return (
    <>
      {themes.map((th) => {
        const list = items[th.cat]
        if (list && !list.length) return null
        return (
          <Section key={th.cat} id={'hub-sec-maps-' + th.cat} className="hub-sec cat-row cat-row-theme" title={th.title()} onAll={() => open(th.cat)} track={'maps_theme_all'}>
            <TileGrid
              rows={1}
              loading={!list}
              data={'maps_theme'}
              items={(list || []).map((c, i) => (
                <SiteTile key={c.slug} card={c} sec={sec} list={'maps_' + th.cat} pos={i} onOpenPack={onOpenPack} />
              ))}
            />
          </Section>
        )
      })}
    </>
  )
}

/** «Свой сервер за минуту · от N ₽» между рядами главной: цена — самый дешёвый платный тариф (месяц при годовой оплате), как на сайте. */
export function HostPromo() {
  const tt = useT()
  const [price, setPrice] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void loadPlanViews()
      .then((list) => {
        const cheapest = list[0]
        if (alive && cheapest) setPrice(fromPrice(cheapest).text)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return (
    <section className="card cat-host-promo">
      <span className="mk-px-ring cat-host-promo-ring" aria-hidden="true" />
      <img className="cat-host-promo-art" src="/lobby/duo@2x.webp" alt="" draggable={false} />
      <div className="cat-host-promo-t">
        <b>{tt('Свой сервер за минуту')}</b>
        {price ? <span>{tt('от {price} в месяц', { price })}</span> : <span className="skel skel-line" style={{ width: 120 }} />}
      </div>
      <button
        className="btn md primary"
        data-track="home_host_promo"
        onClick={() => {
          track('hosting_action', { action: 'home_promo' })
          openHosting('home_promo')
        }}
      >
        {tt('Создать')}
      </button>
    </section>
  )
}
