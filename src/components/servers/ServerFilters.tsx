import { Icon } from '../Icon'
import { Select } from '../Select'
import { openExt } from '../../lib/api'
import { useT } from '../../i18n'
import { SERVER_TABS } from '../../state/servers'
import type { FeedSortId } from '../../state/ratingFeed'
import { siteUrl } from '../../lib/siteUrl'

export interface SrvFilterState {
  q: string
  mode: string
  ver: string
  lang: '' | 'ru' | 'int'
  license: '' | 'LICENSE' | 'CRACKED'
  live: boolean
  sort: FeedSortId
}

type Props = SrvFilterState & {
  versions: { version: string; servers: number }[]
  active: boolean
  sorts: [FeedSortId, string][]
  set: (patch: Partial<SrvFilterState>) => void
  reset: () => void
}

/** Одна компактная строка: поиск по названию, режим, версия, язык, лицензия, онлайн, порядок и «Добавить свой сервер в рейтинг». */
export function ServerFilters(p: Props) {
  const t = useT()
  const lic: [SrvFilterState['license'], string][] = [
    ['', t('Любая лицензия')],
    ['LICENSE', t('Лицензия')],
    ['CRACKED', t('Пиратка')],
  ]
  return (
    <>
      <div className="svx-bar v8-srv-filters" role="group" aria-label={t('Фильтры')}>
        <label className="input mr-search svx-name">
          <Icon id="i-search" />
          <input value={p.q} placeholder={t('Название')} maxLength={60} aria-label={t('Поиск по названию')} onChange={(e) => p.set({ q: e.target.value })} />
          {p.q ? (
            <button type="button" className="hs-clear" aria-label={t('Очистить')} onClick={() => p.set({ q: '' })}>
              <Icon id="i-x" />
            </button>
          ) : null}
        </label>
        <Select width={124} blank={t('Режим')} value={p.mode} onChange={(v) => p.set({ mode: v })} options={SERVER_TABS.map(([label, v]) => ({ value: v, label: v ? t(label) : t('Любой режим') }))} />
        <Select width={112} blank={t('Версия')} search value={p.ver} onChange={(v) => p.set({ ver: v })} options={[{ value: '', label: t('Любая версия') }, ...p.versions.map((x) => ({ value: x.version, label: x.version, sub: String(x.servers) }))]} />
        <Select
          width={112}
          blank={t('Язык')}
          value={p.lang}
          onChange={(v) => p.set({ lang: v as SrvFilterState['lang'] })}
          options={[
            { value: '', label: t('Любой язык') },
            { value: 'ru', label: t('Русский') },
            { value: 'int', label: t('Другие') },
          ]}
        />
        <Select width={132} blank={t('Лицензия')} value={p.license} onChange={(v) => p.set({ license: v as SrvFilterState['license'] })} options={lic.map(([value, label]) => ({ value, label }))} />
        <div className="segs">
          <button type="button" className={'seg' + (p.live ? ' on' : '')} aria-pressed={p.live} aria-label={t('Онлайн')} data-track="servers_filter_live" onClick={() => p.set({ live: !p.live })}>
            <Icon id="i-users" />
            <span className="svx-w">{t('Онлайн')}</span>
          </button>
        </div>
        <Select width={134} align="right" value={p.sort} onChange={(v) => p.set({ sort: v as FeedSortId })} options={p.sorts.map(([value, label]) => ({ value, label }))} />
        {/* Сброс появляется рядом, а «Добавить сервер» не уходит со своего места. */}
        {p.active ? (
          <button type="button" className="btn sm secondary svx-ipbtn on" data-track="servers_reset" aria-label={t('Сбросить')} title={t('Сбросить')} onClick={p.reset}>
            <Icon id="i-x" />
          </button>
        ) : null}
        <button type="button" className="btn sm secondary svx-ipbtn" data-track="rating_add_server" aria-label={t('Добавить сервер')} title={t('Добавить сервер')} onClick={() => openExt(siteUrl('/rating/add'))}>
          <Icon id="i-plus" />
        </button>
      </div>
    </>
  )
}
