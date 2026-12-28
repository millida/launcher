import { useEffect, useMemo, useState } from 'react'
import { Overlay } from '../v8/Overlay'
import { Icon } from '../Icon'
import { SiteCatalog } from '../catalog/SiteCatalog'
import { MapShelf } from './MapShelf'
import { useServerSite } from '../catalog/siteStore'
import type { CatalogTarget } from '../catalog/target'
import { WizDots } from './WizDots'
import { useT } from '../../i18n'
import '../../styles/pixel/host-wizard.css'

/** Что можно поставить на сервер: плитка → раздел каталога. */
const KINDS: { slug: 'mods' | 'modpacks' | 'maps' | 'plugins'; icon: string }[] = [
  { slug: 'mods', icon: 'i-blocks' },
  { slug: 'modpacks', icon: 'i-box' },
  { slug: 'maps', icon: 'i-map' },
  { slug: 'plugins', icon: 'i-server-cog' },
]

/**
 * «Добавить на сервер» — мастер из четырёх шагов: 1 «Что ставим» (плитки → каталог раздела), 2 «На какой сервер»,
 * 3 «Что произойдёт», 4 «Установка». Шаги 2–4 ведёт окно `HostInstall` по нажатию «На сервер» в строке каталога
 * (каталог `SiteCatalog target="server"` не менялся). Сервер известен заранее (`startId` или он один) — шаг 2 пропускается.
 */
export default function AddToServer({ servers, startId, section, onClose }: { servers: { id: string; name: string }[]; startId?: string; section?: 'maps'; onClose: () => void }) {
  const t = useT()
  // «Поставить карту»: каталог открывается сразу на картах, плитки пропущены.
  const [picked, setPicked] = useState<(typeof KINDS)[number]['slug'] | null>(section || null)
  useEffect(() => {
    if (picked) useServerSite.getState().setSection(picked)
  }, [picked])
  // Пустой id — «сервер выберут на шаге 2» (`HostInstall` получает пустое значение как «не задан»).
  const id = startId && servers.some((s) => s.id === startId) ? startId : servers.length === 1 ? servers[0].id : ''
  const target = useMemo<CatalogTarget>(() => ({ kind: 'server', serverId: id }), [id])
  // «Поставить карту»: сразу сетка обложек, без плиток и полоски шагов.
  if (section === 'maps')
    return (
      <Overlay wide title={t('Поставить карту')} onClose={onClose}>
        <MapShelf target={target} />
      </Overlay>
    )
  const titles = [t('Что ставим'), t('На какой сервер'), t('Что произойдёт'), t('Установка')]
  const label: Record<string, string> = { mods: t('Моды'), modpacks: t('Сборки'), maps: t('Карты'), plugins: t('Плагины') }

  if (!picked)
    return (
      <Overlay center size={560} title={t('Добавить на сервер')} onClose={onClose}>
        <div className="hpp-wiz">
          <WizDots titles={titles} step={1} label={t('Добавить на сервер')} />
          <div className="hpp-step">
            <h3 className="v8-wiz-h">{titles[0]}</h3>
            <div className="v8-wiz-kinds">
              {KINDS.map((k) => (
                <button key={k.slug} type="button" className="v8-wiz-kind" data-sound="nav" data-track="add_kind" data-id={k.slug} onClick={() => setPicked(k.slug)}>
                  <Icon id={k.icon} />
                  <b>{label[k.slug]}</b>
                  <span className="mk-px-ring" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div className="v8-dlg-btns v8-wiz-btns hpp-nav">
            <span className="v8-wiz-next">{t('Дальше: на какой сервер')}</span>
            <button type="button" className="btn md secondary" data-track="cancel" onClick={onClose}>
              {t('Отмена')}
            </button>
          </div>
        </div>
      </Overlay>
    )
  return (
    <Overlay wide title={t('Добавить на сервер')} onClose={onClose}>
      <div className="hpp-wiz as-cat-head">
        <WizDots titles={titles} step={1} label={t('Добавить на сервер')} />
        <div className="v8-dlg-btns v8-wiz-btns hpp-nav">
          {section ? null : (
            <button type="button" className="btn md secondary" data-sound="nav" data-track="add_back" onClick={() => setPicked(null)}>
              {t('Назад')}
            </button>
          )}
          <span className="v8-wiz-next">{t('Дальше: на какой сервер')}</span>
        </div>
      </div>
      <div className="cat2-host" key={picked}>
        <SiteCatalog target={target} />
      </div>
    </Overlay>
  )
}
