import { useEffect } from 'react'
import { Icon } from '../Icon'
import { hasMillidaAccount } from '../../lib/api'
import type { LobbyMode } from '../../state/lobbyMode'
import { openPvp } from '../../state/pvp'
import { useTiers } from '../../state/tiers'
import { usePartyStore } from '../../state/party'
import { openSettings } from '../../state/ui'
import { tierNick } from '../top/TierBoard'
import { useT } from '../../i18n'
import { TIERS_SECTION_PUBLIC } from '../../lib/tiersSection'

/**
 * Над доком «Играть» — топ недели и «Комнаты». Неделя считается по приросту ELO в рейтинговых боях
 * (владелец 12.10.2026). «Комнаты» — как в Goose Goose Duck: список живых серверов, клик по строке —
 * сразу в игре; сборов группы, «Позвать» и автозаходов больше нет (владелец 08.12.2026).
 */
export function LobbyChips({ on }: { on: boolean; mode?: LobbyMode | null }) {
  const t = useT()
  const signedIn = hasMillidaAccount()
  const nick = signedIn ? tierNick() : ''
  const week = useTiers((s) => s.periodRows['week:all'])
  const row = nick && week ? week.find((r) => r.name.toLowerCase() === nick.toLowerCase()) ?? null : null

  useEffect(() => {
    if (on && TIERS_SECTION_PUBLIC) void useTiers.getState().loadPeriod('week', 'all')
  }, [on])

  const open = () => openPvp('play')
  const rooms = () => usePartyStore.getState().set({ roomsOpen: true })

  return (
    <div className="lobby-chips">
      {TIERS_SECTION_PUBLIC && (
        <button className={'lchip lchip-tier' + (row ? '' : ' bait')} data-track="lobby_top" onClick={open}>
          <Icon id="i-trophy" />
          <b>{t('Топ недели')}</b>
          {row ? (
            <span className="lchip-pos">
              #{row.pos}
              <i>
                {(row.eloDelta ?? 0) >= 0 ? '+' : ''}
                {row.eloDelta ?? 0}
              </i>
            </span>
          ) : (
            <span className="lchip-go">{t('Войти в топ')}</span>
          )}
        </button>
      )}
      <button className="lchip lchip-party" data-sound="open" data-track="rooms_open" aria-haspopup="dialog" onClick={rooms}>
        <Icon id="i-search" />
        <b>{t('Комнаты')}</b>
      </button>
      <button className="lchip" data-sound="open" data-track="clips_open" onClick={() => openSettings('clips')}>
        <Icon id="i-camera" />
        <b>{t('Клипы')}</b>
      </button>
    </div>
  )
}
