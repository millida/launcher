import { Icon } from '../Icon'
import type { LobbyMode } from '../../state/lobbyMode'
import { usePartyStore } from '../../state/party'
import { openSettings } from '../../state/ui'
import { useT } from '../../i18n'

/**
 * Над доком «Играть» — «Комнаты» и «Клипы». «Комнаты» — как в Goose Goose Duck: список живых серверов, клик по строке —
 * сразу в игре; сборов группы, «Позвать» и автозаходов больше нет (владелец 08.12.2026).
 */
export function LobbyChips(_props: { on: boolean; mode?: LobbyMode | null }) {
  const t = useT()
  const rooms = () => usePartyStore.getState().set({ roomsOpen: true })

  return (
    <div className="lobby-chips">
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
