import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { HostPlanPicker } from '../HostPlanPicker'
import { BannerCarousel } from '../v8/BannerCarousel'
import type { BannerCarouselSlide } from '../v8/BannerCarousel'
import { ONEBLOCK_ART } from '../playhub/modeIcon'
import { ABONENT_SLUG } from '../abonent/content'
import { ARCANIA2_SLUG } from '../../lib/arcaniaRelease'
import { ONEBLOCK_PACK } from '../../lib/ownServer'
import { hasMillidaAccount, openExt } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { setScreen } from '../../state/ui'
import { loadListing } from './site'
import { useSite } from './siteStore'
import { useT } from '../../i18n'

/**
 * Баннер наверху каталога — та же карусель, что в «Рекомендациях» Библиотеки (общий `BannerCarousel`,
 * владелец 16.12.2026): Arcania, OneBlock, Абонент, свой сервер и тренд недели. Картинки — файлы сайта и лаунчера.
 */
const SITE = 'https://millida.net'
const ARC = SITE + '/partners/arcania-2/'
const ABONENT_BG = 'https://cdn.millida.net/t/catalog/launcher-packs/abonent/page/site/abonent/video/menu_fire.jpg'

/** Тренд недели: тот же закреп, что у плитки «Боря» на millida.net/mods (`catalog-trend-pins.ts` сайта). */
const TREND = { title: 'Боря', q: 'боря', section: 'mods' as const, until: '2027-01-15' }

function useTrendCover(): string | null {
  const [cover, setCover] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void loadListing({ section: TREND.section, q: TREND.q, perPage: 4 })
      .then((l) => alive && setCover(l.items.find((c) => c.cover)?.cover || l.items.find((c) => c.icon)?.icon || null))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return cover
}

export function CatalogBanner({ onOpenPack }: { onOpenPack?: (slug: string) => boolean | void }) {
  const t = useT()
  const [host, setHost] = useState(false)
  const trendCover = useTrendCover()
  const trendLive = new Date().toISOString().slice(0, 10) <= TREND.until
  const open = (slug: string, site: string) => {
    if (onOpenPack?.(slug) === false || !onOpenPack) openExt(site)
  }
  const slides: BannerCarouselSlide[] = [
    { id: 'arcania', kind: 'premium', title: 'Arcania 2.0', cta: t('Играть'), tag: t('Премиум'), image: ARC + 'boss-malora.webp', focus: '70% 30%', side: 'left', onClick: () => open(ARCANIA2_SLUG, SITE + '/launcher/arcania') },
    { id: 'oneblock', kind: 'mode', title: 'OneBlock', cta: t('Играть'), tag: t('Наш сервер'), image: ONEBLOCK_ART.bg, side: 'left', onClick: () => open(ONEBLOCK_PACK, SITE + '/modpacks/' + ONEBLOCK_PACK) },
    { id: 'abonent', kind: 'premium', title: t('Абонент'), cta: t('Играть'), tag: t('Премиум'), image: ABONENT_BG, side: 'left', onClick: () => open(ABONENT_SLUG, SITE + '/launcher/abonent') },
    {
      id: 'create_server',
      kind: 'hosting',
      title: t('Свой сервер'),
      cta: t('Создать'),
      tag: t('Хостинг'),
      image: '/lobby/duo@2x.webp',
      focus: '50% 4%',
      side: 'left',
      onClick: () => (hasMillidaAccount() ? setHost(true) : showLogin()),
    },
    ...(trendLive && trendCover
      ? [
          {
            id: 'trend',
            kind: 'trend',
            title: TREND.title,
            cta: t('Смотреть'),
            tag: t('Тренд недели'),
            image: trendCover,
            side: 'left' as const,
            onClick: () => {
              const st = useSite.getState()
              if (st.section !== TREND.section) st.setSection(TREND.section)
              useSite.getState().patch({ q: TREND.q })
            },
          },
        ]
      : []),
  ]
  return (
    <>
      <BannerCarousel className="cat-carousel" span={2} track="catalog" autoMs={6000} slides={slides} />
      {host ? createPortal(<HostPlanPicker mode="create" onClose={() => setHost(false)} onDone={() => {}} onOpenServer={() => setScreen('hosting')} />, document.body) : null}
    </>
  )
}
