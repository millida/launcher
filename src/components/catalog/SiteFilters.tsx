import { HORIZON_MODS } from '../../lib/horizonMods'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Icon } from '../Icon'
import { MrIcon, TagGlyph } from './SiteRow'
import { SITE_SECTIONS, capFirst, categoryIconSrc, categoryLabel, fmtNum, loaderIconSrc, loaderLabel, loaderTone } from './site'
import { useCatalogHide } from './catalogHide'
import type { SiteFacets, SiteSection } from './site'
import type { SiteAccess, SiteSort } from './siteStore'
import type { PriceFilter, SideFilter } from './sections'
import { t, useT } from '../../i18n'
import { sellsPaidPacks } from '../../lib/paidPacks'

/*
 * Колонка фильтров — как на сайте (`mr-filters.tsx`): группы «Версия игры»,
 * «Загрузчик», «Категории» со сворачиванием, пиксельной галочкой и числом
 * материалов; у версий сперва видны наполненные (от 12 материалов), «Показать
 * все · N» раскрывает весь список в порядке версий. Версия и загрузчик
 * выбираются по одному, повторное нажатие снимает выбор — поведение галочки
 * на сайте.
 */

const VISIBLE = 10

export interface FilterOpt {
  key: string
  label: string
  count?: number
  active: boolean
  onPick: () => void
  icon?: ReactNode
  tone?: string | null
}

export function FilterGroup({
  title,
  opts,
  lead,
  name,
}: {
  title: string
  opts: FilterOpt[]
  lead?: (o: FilterOpt) => boolean
  /** Машинное имя фильтра для аналитики: filter_<name>. */
  name?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(true)
  const head = (lead ? opts.filter(lead) : opts).slice(0, VISIBLE)
  const shown = head.length ? head : opts.slice(0, 1)
  const hidden = opts.length - shown.length
  const [more, setMore] = useState(() => opts.some((o) => o.active && !shown.includes(o)))
  if (!opts.length) return null
  return (
    <div className={'card mr-group' + (open ? ' is-open' : '')}>
      <button type="button" className="mr-group-head" aria-expanded={open} data-track={name ? 'filter_' + name + '_group' : undefined} onClick={() => setOpen((v) => !v)}>
        <span>{title}</span>
        <Icon id="i-chev-d" />
      </button>
      {open ? (
        <div className="mr-opts">
          {(more ? opts : shown).map((o) => (
            <Opt key={o.key} o={o} name={name} />
          ))}
          {hidden && !more ? (
            <button type="button" className="mr-more-btn" data-track={name ? 'filter_' + name + '_more' : undefined} onClick={() => setMore(true)}>
              {t('Показать все · {n}', { n: hidden })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function Opt({ o, name }: { o: FilterOpt; name?: string }) {
  const tone = o.tone ? ({ color: o.tone } as CSSProperties) : undefined
  return (
    <button
      type="button"
      className={'mr-opt' + (o.active ? ' is-on' : '')}
      aria-pressed={o.active}
      data-track={name ? 'filter_' + name : undefined}
      data-id={name ? o.key : undefined}
      onClick={o.onPick}
    >
      <span className={'mr-check' + (o.active ? ' is-on' : '')} aria-hidden="true" />
      <span className="mr-opt-label">
        {o.icon ? (
          <span className="mr-opt-ic" style={tone}>
            {o.icon}
          </span>
        ) : null}
        <span className="mr-opt-name" style={tone}>
          {o.label}
        </span>
      </span>
      {o.count !== undefined ? <span className="mr-opt-cnt">{fmtNum(o.count)}</span> : null}
    </button>
  )
}

/* ── Ключи: компактная панель как на сайте (`mr-filters.tsx`, 30.09.2026) ── */

const sorts = (): [SiteSort, string][] => [
  ['relevance', t('По релевантности')],
  ['recommended', t('Рекомендуемые')],
  ['popular', t('По скачиваниям')],
  ['follows', t('По подписчикам')],
  ['new', t('Новые')],
  ['updated', t('Обновлённые')],
]
/** Без поиска релевантности нет; подписчиков и «обновлённых» — только если сервер их знает. */
const sortsFor = (searching: boolean, server: string[]) =>
  sorts().filter(([id]) => (id === 'relevance' ? searching : id === 'follows' || id === 'updated' ? server.includes(id) : true))

/** Закрывает раскрытый список по клику мимо и по Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open, close])
  return ref
}

const prices = (): [PriceFilter, string][] => [
  ['free', t('Бесплатно')],
  ['paid', t('Платно')],
]

const accessKinds = (): [Exclude<SiteAccess, 'all'>, string][] => [
  ['premium', t('Премиум')],
  ['free', t('Обычные')],
]

export function SiteFilters({
  sec,
  facets,
  version,
  loader,
  category,
  access,
  ruCount = 0,
  use = null,
  price = null,
  side = null,
  sort,
  onSort,
  horizon = false,
  searching,
  serverSorts,
  onPatch,
  onReset,
}: {
  sec: SiteSection
  facets: SiteFacets | null
  version: string | null
  loader: string | null
  category: string | null
  /** Только у сборок: премиум-сборки Millida или обычные. Фильтр, а не полоса над карточками (владелец 29.09.2026). */
  access?: SiteAccess
  /** Переводов Millida на русский: есть — в колонке группа «Язык». */
  ruCount?: number
  /** «Для чего», цена — колонки фильтров сайта (30.09.2026). */
  use?: string | null
  price?: PriceFilter | null
  /** Only mods the server does not need. */
  side?: SideFilter | null
  /** Сортировка — выпадающий список вверху панели, как на сайте. */
  sort?: SiteSort
  onSort?: (v: SiteSort) => void
  /** Идёт поиск — в сортировке появляется «По релевантности». */
  searching?: boolean
  /** Сортировки, которые знает сервер. */
  serverSorts?: string[]
  /** Раздел «Моды» самого лаунчера: в загрузчиках стоит и Horizon (моды берутся из нашего списка). */
  horizon?: boolean
  onPatch: (p: {
    version?: string | null
    loader?: string | null
    category?: string | null
    access?: SiteAccess
      use?: string | null
    price?: PriceFilter | null
    side?: SideFilter | null
  }) => void
  onReset: () => void
}) {
  const t = useT()
  const hide = useCatalogHide()
  if (!facets) return <FiltersSkeleton />
  const versions: FilterOpt[] = facets.versions.map((v) => ({
    key: v.value,
    label: v.value,
    count: v.count,
    active: version === v.value,
    onPick: () => onPatch({ version: version === v.value ? null : v.value }),
  }))
  const loaders: FilterOpt[] = sec.loaderAxis
    ? facets.loaders
        // Хвост из единиц («canvas 2», «Fabric 1» у шейдеров) — шум: прячем, пока не выбран.
        .filter((l) => l.count >= 10 || loader === l.value)
        // Только загрузчики этого раздела: у модов — Fabric, Forge, NeoForge, Quilt, без
        // «Дата-пак», «Paper» и «Ванильная игра» (владелец 10.10.2026: «фильтры продумай»).
        .filter((l) => loader === l.value || loaderFitsSection(sec, l.value))
        .slice(0, 14)
        .map((l) => {
        const src = loaderIconSrc(l.value)
        return {
          key: l.value,
          label: capFirst(loaderLabel(l.value)),
          count: l.count,
          tone: loaderTone(l.value),
          icon: src ? <TagGlyph node={<MrIcon src={src} size={12} />} tone={loaderTone(l.value)} /> : null,
          active: loader === l.value,
          onPick: () => onPatch({ loader: loader === l.value ? null : l.value }),
        }
      })
    : []
  if (sec.loaderAxis && horizon) {
    loaders.push({
      key: 'horizon',
      label: 'Horizon',
      count: HORIZON_MODS.length,
      icon: <TagGlyph node={<img src="/loaders/horizon.png" alt="" width={12} height={12} draggable={false} />} />,
      active: loader === 'horizon',
      onPick: () => onPatch({ loader: loader === 'horizon' ? null : 'horizon' }),
    })
  }
  const cats: FilterOpt[] = (facets.categories || []).map((c) => {
    const src = categoryIconSrc(c.value)
    return {
      key: c.value,
      label: categoryLabel(c.value),
      count: c.count,
      icon: src ? <TagGlyph node={<MrIcon src={src} size={12} />} /> : null,
      active: category === c.value,
      onPick: () => onPatch({ category: category === c.value ? null : c.value }),
    }
  })
  // Переводы студии на русский — строкой фильтра с подсветкой (владелец 12.10.2026: «слева надо выделить»).
  const langOpts: FilterOpt[] = [
    {
      key: 'ru',
      label: t('На русском'),
      count: ruCount,
      icon: <i className="mr-ru-badge">RU</i>,
      tone: 'var(--m-rarity-rare)',
      active: access === 'ru',
      onPick: () => onPatch({ access: access === 'ru' ? 'all' : 'ru' }),
    },
  ]
  const accessOpts: FilterOpt[] = access && sellsPaidPacks()
    ? accessKinds().map(([id, label]) => ({
        key: id,
        label,
        active: access === id,
        onPick: () => onPatch({ access: access === id ? 'all' : id }),
      }))
    : []
  const uses: FilterOpt[] = (facets.uses || []).map((u) => ({
    key: u.value,
    label: t(u.label),
    count: u.count,
    active: use === u.value,
    onPick: () => onPatch({ use: use === u.value ? null : u.value }),
  }))
  const priceOpts: FilterOpt[] = (sellsPaidPacks() ? prices() : []).map(([id, label]) => ({
    key: id,
    label,
    active: price === id,
    onPick: () => onPatch({ price: price === id ? null : id }),
  }))
  const sides: FilterOpt[] =
    sec.kind === 'mod'
      ? [
          {
            key: 'client',
            label: t('Только для клиента'),
            active: side === 'client',
            onPick: () => onPatch({ side: side === 'client' ? null : 'client' }),
          },
        ]
      : []
  const hideOpts: FilterOpt[] = SITE_SECTIONS.includes(sec)
    ? [{ key: 'installed', label: t('Установленное'), active: hide.installed, onPick: () => hide.setInstalled(!hide.installed) }]
    : []
  const excludeOpts: FilterOpt[] = (facets.categories || []).map((c) => ({
    key: c.value,
    label: categoryLabel(c.value),
    active: hide.excluded.includes(c.value),
    onPick: () => hide.toggleExcluded(c.value),
  }))
  const anyActive = !!(version || loader || category || use || price || side || (access && access !== 'all'))
  const hideAll: FilterOpt[] = [
    ...hideOpts,
    ...excludeOpts.map((o) => ({ ...o, label: t('Без: {name}', { name: o.label }) })),
  ]
  const chips: BarChipSpec[] = [
    ...(access && ruCount ? [{ id: 'lang', label: t('Язык'), opts: langOpts }] : []),
    { id: 'version', label: t('Версия'), opts: versions, search: true, wide: true },
    { id: 'loader', label: t('Загрузчик'), opts: loaders },
    { id: 'use', label: t('Для чего'), opts: uses },
    { id: 'category', label: t('Категория'), opts: cats, search: cats.length > 12, wide: true },
    { id: 'side', label: t('Сторона'), opts: sides },
    ...(access && accessOpts.length ? [{ id: 'access', label: t('Доступ'), opts: accessOpts }] : []),
    ...(!access && priceOpts.length ? [{ id: 'price', label: t('Цена'), opts: priceOpts }] : []),
    { id: 'hide', label: t('Скрыть'), opts: hideAll, multi: true },
  ].filter((c) => c.opts.length > 0)
  return (
    <div className="mr-fbar" role="group" aria-label={t('Фильтры')}>
      {chips.map((c) => (
        <BarChip key={c.id} {...c} />
      ))}
      {anyActive ? (
        <button type="button" className="seg cf-reset" data-track="filter_reset" onClick={onReset}>
          <Icon id="i-x" />
          {t('Сбросить')}
        </button>
      ) : null}
      {sort && onSort ? <SortChip value={sort} onPick={onSort} searching={!!searching} server={serverSorts || []} /> : null}
    </div>
  )
}

interface BarChipSpec {
  id: string
  label: string
  opts: FilterOpt[]
  /** Поле поиска в списке (версии, много категорий). */
  search?: boolean
  /** Можно отметить несколько — список не закрывается после выбора. */
  multi?: boolean
  wide?: boolean
  /** Выбор всегда есть (сортировка): подпись как есть, без крестика и подсветки. */
  fixed?: boolean
}

/** Чип фильтра: название, выбранное значение, список по нажатию; активный снимается крестиком. */
function BarChip({ id, label, opts, search, multi, wide, fixed }: BarChipSpec) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useDismiss(open, () => setOpen(false))
  const act = fixed ? [] : opts.filter((o) => o.active)
  const text = act.length === 0 ? label : act.length === 1 ? label + ': ' + act[0]!.label : label + ': ' + act.length
  const needle = q.trim().toLowerCase()
  const list = needle ? opts.filter((o) => o.label.toLowerCase().includes(needle)) : opts
  return (
    <div className="cf-chip" ref={ref}>
      <span className="cf-pair">
        <button type="button" className={'seg cf-btn' + (act.length ? ' on' : '')} aria-expanded={open} data-track={'filter_' + id + '_open'} onClick={() => setOpen((v) => !v)}>
          <span className="cf-t">{text}</span>
          {act.length ? null : <Icon id="i-chev-d" />}
        </button>
        {act.length ? (
          <button type="button" className="seg cf-x on" aria-label={t('Снять: {name}', { name: label })} data-track={'filter_' + id + '_clear'} onClick={() => act.forEach((o) => o.onPick())}>
            <Icon id="i-x" />
          </button>
        ) : null}
      </span>
      {open ? (
        <div className={'card cf-pop' + (wide ? ' is-wide' : '')}>
          {search ? (
            <label className="mr-pick-q">
              <Icon id="i-search" />
              <input type="search" autoFocus value={q} placeholder={t('Найти')} aria-label={t('Найти')} onChange={(e) => setQ(e.target.value)} />
            </label>
          ) : null}
          <div className="cf-list">
            {list.map((o) => (
              <button
                key={o.key}
                type="button"
                className={'cf-opt' + (o.active ? ' is-on' : '')}
                aria-pressed={o.active}
                data-track={'filter_' + id}
                data-id={o.key}
                onClick={() => {
                  o.onPick()
                  if (!multi) setOpen(false)
                }}
              >
                <span className={'mr-check' + (o.active ? ' is-on' : '')} aria-hidden="true" />
                {o.icon ? <span className="mr-key-ic" style={o.tone ? ({ color: o.tone } as CSSProperties) : undefined}>{o.icon}</span> : null}
                <span className="cf-t">{o.label}</span>
                {o.count !== undefined ? <span className="mr-key-n">{fmtNum(o.count)}</span> : null}
              </button>
            ))}
            {list.length === 0 ? <div className="mr-pick-none">{t('Ничего нет')}</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SortChip({ value, onPick, searching, server }: { value: SiteSort; onPick: (v: SiteSort) => void; searching: boolean; server: string[] }) {
  const t = useT()
  const list = sortsFor(searching, server)
  const cur = sorts().find(([id]) => id === value) ?? list[0]!
  const opts: FilterOpt[] = list.map(([id, label]) => ({ key: id, label, active: id === value, onPick: () => onPick(id) }))
  return (
    <div className="cf-sort">
      <BarChip id="sort" label={t('Сорт.:') + ' ' + cur[1]} opts={opts} fixed />
    </div>
  )
}

const MOD_LOADERS = new Set(['fabric', 'forge', 'neoforge', 'quilt', 'legacy-fabric', 'ornithe', 'babric', 'liteloader', 'rift'])
const PLUGIN_LOADERS = new Set(['paper', 'spigot', 'bukkit', 'purpur', 'folia', 'sponge', 'velocity', 'bungeecord', 'waterfall', 'geyser'])
const SHADER_LOADERS = new Set(['iris', 'optifine', 'canvas', 'vanilla'])

/** Загрузчик к месту в этом разделе: в «Все» — как у модов (главный вопрос — «под Fabric?»). */
function loaderFitsSection(sec: Pick<SiteSection, 'kind' | 'slug'>, value: string): boolean {
  if (sec.kind === 'plugin' || sec.kind === 'serverpack') return PLUGIN_LOADERS.has(value)
  if (sec.kind === 'shader') return SHADER_LOADERS.has(value)
  if (sec.kind === 'mod' || sec.kind === 'modpack' || sec.slug === 'all') return MOD_LOADERS.has(value)
  return true
}

/** Пока фильтры в пути — тот же ряд из серых чипов. */
function FiltersSkeleton() {
  return (
    <div className="mr-fbar cat-skel" aria-hidden="true">
      {[84, 104, 96, 110, 90].map((w, k) => (
        <span key={k} className="seg cf-btn" style={{ width: w }}>
          <span className="skel-text" style={{ width: '70%' }} />
        </span>
      ))}
    </div>
  )
}
