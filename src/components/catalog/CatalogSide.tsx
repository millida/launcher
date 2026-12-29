import { PxIcon } from '../PxIcon'
import type { SectionSlug } from './sections'

/** Пиксельные предметы пака (public/build-icons/mr): у каждого пункта свой, без повторов. */
const ITEM = (n: string) => '/build-icons/mr/' + n + '.png'
const SECTION_ITEM: Record<SectionSlug, string> = {
  all: ITEM('grass-block'),
  modpacks: ITEM('bookshelf'),
  'server-packs': ITEM('furnace'),
  mods: ITEM('cogwheel'),
  plugins: ITEM('redstone-block'),
  'data-packs': ITEM('command-block'),
  'texture-packs': ITEM('crafting-table'),
  shaders: ITEM('beacon'),
  maps: ITEM('globe'),
  seeds: ITEM('slime-block'),
  skins: ITEM('creeper'),
  capes: ITEM('space-helmet'),
  heads: ITEM('skeleton'),
}
const EXTRA_ITEM: Record<string, string> = {
  servers: ITEM('terminal'),
  favorites: ITEM('lantern'),
  purchases: ITEM('backpack'),
  publish: ITEM('wrench'),
}
const Img = ({ src }: { src: string }) => <img className="mr-side-img" src={src} alt="" width={36} height={36} draggable={false} />
import { useT } from '../../i18n'

/**
 * Разделы каталога — колонкой слева, как «Разделы» на millida.net/market (владелец 17.12.2026):
 * один столбец по порядку сайта, значок цвета раздела, выбранный подсвечен. «Серверы» — тоже раздел.
 * Избранное и Покупки — мелко внизу, «Выложить своё» — тихой строкой под ними.
 */
export interface SideExtra {
  id: string
  label: string
  px?: string
  tint?: string
  count?: number
}

export function CatalogSide({
  section,
  sections,
  own,
  extras,
  onPick,
  onOwn,
  onPublish,
}: {
  section: string
  sections: Array<{ slug: string; title: string }>
  own: string | null
  extras: SideExtra[]
  onPick: (slug: string) => void
  onOwn: (id: string) => void
  onPublish: () => void
}) {
  const t = useT()
  const servers = extras.find((x) => x.id === 'servers')
  const low = extras.filter((x) => x.id === 'favorites' || x.id === 'purchases')
  const rest = extras.filter((x) => x !== servers && !low.includes(x))
  const row = (x: SideExtra, small?: boolean) => (
    <Item key={x.id} on={own === x.id} small={small} track={'cat_' + x.id} onClick={() => onOwn(x.id)} icon={EXTRA_ITEM[x.id] ? <Img src={EXTRA_ITEM[x.id]!} /> : x.px ? <PxIcon name={x.px} size={36} /> : null}>
      {x.label}
      {x.count ? <span className="mr-side-n">{x.count}</span> : null}
    </Item>
  )
  return (
    <aside className="card mr-side" aria-label={t('Разделы каталога')}>
      <nav className="mr-side-list">
        {rest.map((x) => row(x))}
        {sections.map((s) => {
          const src = SECTION_ITEM[s.slug as SectionSlug]
          return (
            <Item key={s.slug} on={!own && s.slug === section} track={'cat_' + s.slug} onClick={() => onPick(s.slug)} icon={src ? <Img src={src} /> : null}>
              {s.slug === 'modpacks' ? (
                <>
                  <span className="mr-side-long">{s.title}</span>
                  <span className="mr-side-short">{t('Сборки')}</span>
                </>
              ) : (
                s.title
              )}
            </Item>
          )
        })}
        {servers ? row(servers) : null}
      </nav>
      <span className="mr-side-sep" aria-hidden="true" />
      <div className="mr-side-list mr-side-low" role="group" aria-label={t('Своё')}>
        {low.map((x) => row(x, true))}
        <button type="button" className="mr-side-it mr-side-pub" data-track="cat_publish" onClick={onPublish}>
          <span className="mr-side-ic">
            <Img src={EXTRA_ITEM.publish!} />
          </span>
          <span className="mr-side-t">{t('Выложить своё')}</span>
        </button>
      </div>
    </aside>
  )
}

function Item({ on, small, track, onClick, icon, children }: { on: boolean; small?: boolean; track: string; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button type="button" className={'mr-side-it' + (small ? ' sm' : '') + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} data-track={track} onClick={onClick}>
      <span className="mr-side-ic">
        {icon}
      </span>
      <span className="mr-side-t">{children}</span>
    </button>
  )
}
