import { useEffect, useState } from 'react'
import { usePartyStore } from '../../state/party'
import { openCatalogHome } from '../playhub/hubTab'
import { setScreen } from '../../state/ui'
import { liveInterval } from '../../lib/liveInterval'
import { fmtN } from '../../lib/format'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { Plate } from './Dock'

/**
 * «Найти друзей» и «Каталог» — две кнопки посередине над полкой, там же и того же роста, где в выпущенной 2.27.0 стоят
 * «Комнаты» и «Клипы» (владелец 25.12.2026). Герой стоит над ними.
 */

const FRESH_MS = 60_000

/** Сколько комнат открыто: куда можно зайти прямо сейчас. Код списка грузится после старта и в стартовый набор не входит. */
async function openRooms(): Promise<number> {
  const m = await import('../../lib/rooms')
  return (await m.loadRooms()).filter((r) => !r.private && !!r.address && !m.roomFull(r) && !m.roomRisky(r)).length
}

export function DockTop({ on }: { on: boolean }) {
  const t = useT()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on) return
    let alive = true
    const ask = () => void openRooms().then((x) => alive && setN(x), () => {})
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
      <button className="dk-t" data-sound="open" data-track="rooms_open" data-section="lobby_dock" aria-haspopup="dialog" onClick={() => usePartyStore.getState().set({ roomsOpen: true })}>
        <Plate />
        <Icon id="i-users" />
        <b>{t('Найти друзей')}</b>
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
