import { useState, type CSSProperties } from 'react'
import { versionScene, NEWEST, type Scene } from '../../lib/sceneArt'
import { useStageItem } from '../../stage/store'
import { useT } from '../../i18n'
import type { HostServer } from '../../screens/Hosting'
import { HOST_ST, blockSrc } from './HostScene'

/** Сцена своего сервера — арт его версии; на странице её сменит картинка открытого мира, если она есть. */
export const hostScene = (s: HostServer): Scene => versionScene(s.version || NEWEST)

export const hostKey = (s: HostServer) => 'host:' + s.id

/** Иконка сервера; своей нет или не открылась — блок Millida. */
export function HostIcon({ server }: { server: HostServer }) {
  const [bad, setBad] = useState(false)
  const block = blockSrc(server.planPriceKopecks ? 32 : 10)
  return <img src={server.icon && !bad ? server.icon : block} alt="" draggable={false} onError={() => setBad(true)} />
}

const seats = (s: HostServer) => {
  const max = s.maxPlayers || s.planMaxPlayers || 0
  return (s.playersOnline || 0) + (max ? ' / ' + max : '')
}

/** Свой сервер в ряду: иконка, имя, статус. Нажатие — его страница, «Играть» и управление там. */
export function HostTile({ server, onOpen, onPlay }: { server: HostServer; onOpen: () => void; /** Работающий сервер: «Играть» прямо на сцене. */ onPlay?: () => void }) {
  const t = useT()
  const name = server.name || server.slug || t('Мой сервер')
  const st = HOST_ST[server.status || ''] || [t('Выключен'), 'off']
  const on = server.status === 'RUNNING'
  const live = (text: string) => (
    <span className={'svp-live is-' + st[1]}>
      <i />
      {text}
    </span>
  )
  const stage = useStageItem(
    hostKey(server),
    {
      title: name,
      meta: (
        <>
          {live(st[0])}
          {on ? <span>{t('{n} в игре', { n: seats(server) })}</span> : null}
          {server.version ? <span>{server.version}</span> : null}
          {server.address ? <span>{server.address}</span> : null}
        </>
      ),
      scene: hostScene(server),
      object: <HostIcon server={server} />,
      enter: onOpen,
      play: on && onPlay ? { label: t('Играть'), run: onPlay, track: 'host_play' } : undefined,
    },
    [server, t],
  )
  return (
    <button {...stage} type="button" className="svp" data-tile data-sound="open" data-track="server_manage" style={{ '--svp-tone': '#1c3a26' } as CSSProperties} onClick={onOpen}>
      <span className="svp-art">
        <HostIcon server={server} />
      </span>
      <span className="svp-body">
        <b>{name}</b>
        {live(on ? seats(server) : st[0])}
      </span>
    </button>
  )
}
