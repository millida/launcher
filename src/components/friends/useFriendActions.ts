import { quickJoin } from '../../lib/joinServer'
import { friendServer } from '../../lib/friendStatus'
import { joinFriendRoom } from '../../lib/roomJoin'
import { useT } from '../../i18n'
import { rememberServerName } from '../../state/playStats'
import { openChat, type Friend } from '../../state/friends'
import { invitePlay } from '../../state/playInvite'
import { showToast } from '../../state/ui'

/** Что можно сделать с другом: зайти в его комнату или на его сервер, написать, позвать к себе. */
export function useFriendActions(f: Friend) {
  const t = useT()
  const addr = friendServer(f)
  const nick = f.nickname || ''
  const canJoin = !!(f.playing && addr)
  const inRoom = !!f.room?.id
  return {
    canJoin: canJoin || inRoom,
    join: () => {
      if (inRoom && f.room) {
        showToast(t('Место за тобой на 5 минут'))
        void joinFriendRoom(f.room.id, () => {})
        return
      }
      if (!addr) return
      const name = f.serverName || (nick ? t('Сервер {nick}', { nick }) : t('Сервер друга'))
      rememberServerName(addr, name)
      void quickJoin(addr, name).catch(() => {})
    },
    write: () => void openChat(f.userId, nick),
    invite: () => void invitePlay({ id: f.userId, nick }),
  }
}
