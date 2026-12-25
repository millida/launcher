import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { api, hasMillidaAccount } from '../../lib/api'
import { DEMO_USER } from '../../lib/demo'
import { useT } from '../../i18n'
import type { FoundInstance } from '../../ipc/commands'
import type { HostServer } from '../../screens/Hosting'
import '../../styles/20-v8-hubtiles.css'

/** Обложка версии из public/version-covers (как в Play.tsx). */
export const versionCover = (v: string) => '/version-covers/' + v.split('.').slice(0, v.startsWith('1.') ? 2 : 1).join('') + '.jpg'

/** Цвет и буква источника: логотипов чужих лаунчеров в репозитории нет, рисуем свой знак. */
const SRC: Record<string, [string, string]> = {
  curseforge: ['#f6875a', 'C'],
  modrinth: ['#3fe08a', 'M'],
  prism: ['#7fb0ff', 'P'],
  multimc: ['#f0c14b', 'M'],
  tlauncher: ['#ff7b7b', 'T'],
  minecraft: ['#9fd66b', 'm'],
}
const srcKey = (s: string) => {
  const k = s.toLowerCase().replace(/[^a-z]/g, '')
  return Object.keys(SRC).find((x) => k.includes(x)) || 'minecraft'
}

/** Мини-обложки найденных сборок и знаки источников: плитка «Импорт · нашли N». */
export function ImportArt({ found }: { found: FoundInstance[] }) {
  const t = useT()
  const covers = found.slice(0, 2)
  const sources = [...new Set(found.map((f) => f.source))].slice(0, 4)
  return (
    <span className="hub-imp">
      <span className="hub-imp-row">
        {covers.map((f) => (
          <span key={f.path} className="hub-imp-cov" title={f.name}>
            <img src={versionCover(f.version)} alt="" loading="lazy" draggable={false} onError={(e) => ((e.currentTarget.style.visibility = 'hidden'))} />
            <b>{f.version}</b>
            <i>{f.loader ? f.loader[0]!.toUpperCase() + f.loader.slice(1) : t('Ванилла')}</i>
          </span>
        ))}
      </span>
      <span className="hub-imp-src">
        {sources.map((s) => {
          const [c, l] = SRC[srcKey(s)]!
          return (
            <span key={s} className="hub-imp-lg" style={{ background: c }} title={s}>
              {l}
            </span>
          )
        })}
      </span>
    </span>
  )
}

const DEMO_SERVER: HostServer = { id: 'demo', name: 'Выживание друзей', status: 'RUNNING', version: '1.21.4', playersOnline: 4, maxPlayers: 20, planMaxPlayers: 20 }

/** Свои серверы для плитки: живой список, в превью — демо. */
export function useMyServers(): HostServer[] | null {
  const [list, setList] = useState<HostServer[] | null>(null)
  useEffect(() => {
    let alive = true
    const ask = async () => {
      if (import.meta.env.DEV && DEMO_USER && !hasMillidaAccount()) return [DEMO_SERVER]
      if (!hasMillidaAccount()) return null
      const l = await api<HostServer[]>('/hosting/servers/me')
      return Array.isArray(l) ? l : null
    }
    const run = () => ask().then((l) => alive && setList(l)).catch(() => {})
    void run()
    const id = window.setInterval(() => !document.hidden && void run(), 30000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])
  return list
}

/** Мир сервера, состояние и игроки на самой обложке плитки. */
export function ServerArt({ s }: { s: HostServer }) {
  const t = useT()
  const running = s.status === 'RUNNING'
  const wait = s.status === 'STARTING' || s.status === 'INSTALLING' || s.status === 'STOPPING'
  const max = s.maxPlayers || s.planMaxPlayers || 0
  return (
    <span className="hub-srv">
      {s.version ? <img className="hub-srv-bg" src={versionCover(s.version)} alt="" loading="lazy" draggable={false} onError={(e) => ((e.currentTarget.style.visibility = 'hidden'))} /> : null}
      <span className="hub-srv-ic">{s.icon ? <img src={s.icon} alt="" draggable={false} /> : <Icon id="i-server" />}</span>
      <span className={'hub-srv-st ' + (running ? 'on' : wait ? 'wait' : 'off')}>
        <i />
        {running ? t('онлайн') : wait ? t('Запускается') : t('выключен')}
      </span>
      {running ? (
        <span className="hub-srv-pl">
          <Icon id="i-users" /> {(s.playersOnline || 0) + (max ? '/' + max : '')}
        </span>
      ) : null}
    </span>
  )
}
export const serverTileAction = (s: HostServer, t: (k: string) => string) => (s.status === 'RUNNING' ? t('Играть') : t('Включить'))
