import { useEffect, useState } from 'react'
import { useFriends } from '../../state/friends'
import { usePartyStore } from '../../state/party'
import { openCatalogHome } from '../playhub/hubTab'
import { setScreen } from '../../state/ui'
import { liveInterval } from '../../lib/liveInterval'
import { fmtN } from '../../lib/format'
import { useT } from '../../i18n'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { Plate } from './Dock'

/**
 * «Комнаты» и «Каталог» — две кнопки посередине над полкой, там же и того же роста, где в выпущенной 2.27.0 стоят
 * «Комнаты» и «Клипы» (владелец 25.12.2026). Герой стоит над ними. «Комнаты» — самая яркая после «Играть»: лица тех, кто
 * внутри, и сколько их (владелец 26.12.2026).
 */

const FRESH_MS = 60_000
const FACES = 3

interface Inside {
  n: number
  names: string[]
}

/** Сколько людей в открытых комнатах и кто они. Код списка грузится после старта и в стартовый набор не входит. */
async function whoWaits(): Promise<Inside> {
  const [m, live] = await Promise.all([import('../../lib/rooms'), import('../../lib/roomLive')])
  const open = (await m.loadRooms()).filter((r) => !r.private && !!r.address && !m.roomFull(r) && !m.roomRisky(r))
  // Спрашиваем только людные и свои: остальные пустые, ради лиц их трогать незачем.
  const ask = [...open].sort((a, b) => b.online - a.online).slice(0, 3)
  await live.askRooms(ask)
  const { by } = live.useRoomLive.getState()
  return { n: open.reduce((n, r) => n + live.withLive(r, by[r.address]).online, 0), names: ask.flatMap((r) => (by[r.address]?.names ?? []).slice(0, FACES)) }
}

export function DockTop({ on }: { on: boolean }) {
  const t = useT()
  const [inside, setInside] = useState<Inside>({ n: 0, names: [] })
  // Свои друзья в игре — первыми: ради них и нажимают.
  const pals = useFriends((s) => s.friends)
  const faces = [...new Set([...pals.filter((f) => f.room).map((f) => f.nickname || ''), ...inside.names])].filter(Boolean).slice(0, FACES)
  const n = inside.n
  useEffect(() => {
    if (!on) return
    let alive = true
    const ask = () => void whoWaits().then((x) => alive && setInside(x), () => {})
    const first = window.setTimeout(ask, 1500)
    const stop = liveInterval(ask, FRESH_MS)
    return () => {
      alive = false
      window.clearTimeout(first)
      stop()
    }
  }, [on])
  return (
    <div className="dk-up">
      <button className="dk-t dk-find" data-sound="open" data-track="rooms_open" data-section="lobby_dock" aria-haspopup="dialog" onClick={() => usePartyStore.getState().set({ roomsOpen: true })}>
        <Plate />
        {faces.length ? (
          <span className="dk-faces" aria-hidden="true">
            {faces.map((x) => (
              <Head key={x} nick={x} size={32} />
            ))}
          </span>
        ) : (
          <Icon id="i-users" />
        )}
        <b>{t('Комнаты')}</b>
        {n ? <em>{fmtN(n)}</em> : null}
      </button>
      <button
        className="dk-t"
        data-sound="nav"
        data-track="lobby_catalog"
        data-section="lobby_dock"
        onClick={() => {
          openCatalogHome()
          setScreen('playhub')
        }}
      >
        <Plate />
        <Icon id="i-grid" />
        <b>{t('Каталог')}</b>
      </button>
    </div>
  )
}
