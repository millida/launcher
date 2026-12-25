import { Suspense, lazy, useEffect, useRef } from 'react'
import { initParty, acceptPartyInvite, usePartyStore } from '../../state/party'
import { maybeRunLaunch } from '../../lib/partyPlay'
import { initPartyFlow } from '../../state/partyFlow'
import { holdToTalk, leaveRoomVoice, useCall } from '../../state/call'
import { useHasMillida } from '../../state/auth'
import { setScreen, showToast, useUi } from '../../state/ui'
import { PTT_KEY_CODE } from '../lobby/PartyBar'
// Окна пати открываются не в каждом сеансе: код каждого — отдельный чанк, а не часть стартового бандла.
const RoomsMenu = lazy(() => import('../rooms/RoomsMenu').then((m) => ({ default: m.RoomsMenu })))
const PartyRoomsMenu = lazy(() => import('./PartyRoomsMenu').then((m) => ({ default: m.PartyRoomsMenu })))
// Плашка запуска тянет стили комнат: грузим её только когда есть бронь, иначе стартовый CSS растёт на ~23 КБ.
const RoomHoldBar = lazy(() => import('../rooms/RoomHoldBar').then((m) => ({ default: m.RoomHoldBar })))
import { useRoomHold } from '../../state/roomHold'
const RoomInvites = lazy(() => import('../rooms/RoomInvites').then((m) => ({ default: m.RoomInvites })))
const LfgModal = lazy(() => import('./LfgModal').then((m) => ({ default: m.LfgModal })))
const AgeModal = lazy(() => import('./LfgModal').then((m) => ({ default: m.AgeModal })))
const PackConfirmModal = lazy(() => import('./PackConfirmModal').then((m) => ({ default: m.PackConfirmModal })))
const ReportModal = lazy(() => import('./ReportModal').then((m) => ({ default: m.ReportModal })))
import '../../styles/pixel/party.css'
import { useT } from '../../i18n'
import { newcomers } from '../../lib/party'
import { playSound } from '../../lib/sound'
import { notifyAudible } from '../../state/notifyPrefs'
import { showAwayCard } from '../../lib/desktopToast'
import { useGame } from '../../state/game'

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/**
 * Mounted once for the whole app: a party launch or an invite has to reach the player on
 * any screen, and push-to-talk works wherever the launcher window has focus.
 */
export function PartyHost() {
  const t = useT()
  const millida = useHasMillida()
  const inviteOpen = usePartyStore((s) => s.inviteOpen)
  const roomsOpen = usePartyStore((s) => s.roomsOpen)
  const lfgOpen = usePartyStore((s) => s.lfgOpen)
  const ageOpen = usePartyStore((s) => s.ageOpen)
  const packAsk = usePartyStore((s) => s.packAsk)
  const reportAsk = usePartyStore((s) => s.reportAsk)
  const party = usePartyStore((s) => s.party)
  const invites = usePartyStore((s) => s.invites)
  const seen = useRef(new Set<string>())
  const lastPartyId = useRef('')

  useEffect(() => {
    if (!millida) return
    const offFlow = initPartyFlow()
    const offParty = initParty(maybeRunLaunch)
    return () => {
      offFlow()
      offParty()
    }
  }, [millida])

  useEffect(() => {
    const prev = lastPartyId.current
    lastPartyId.current = party ? party.id : ''
    const call = useCall.getState()
    if (prev && prev !== lastPartyId.current && call.roomId === prev) void leaveRoomVoice()
  }, [party])

  // В мою комнату кто-то зашёл: звук и, если окно не в фокусе, уведомление поверх игры или рабочего стола.
  const lastMembers = useRef<{ id: string; ids: string[] } | null>(null)
  useEffect(() => {
    const me = usePartyStore.getState().me
    const prev = lastMembers.current
    const ids = party ? party.members.map((m) => m.userId) : []
    lastMembers.current = party ? { id: party.id, ids } : null
    if (!party || party.leaderId !== me || !prev || prev.id !== party.id) return
    const fresh = newcomers(prev.ids, ids, me)
    const who = party.members.find((m) => m.userId === fresh[0])
    if (!who) return
    if (notifyAudible('room')) playSound('notify')
    // Видимый итог приглашения прямо в лаунчере: «Друг с тобой» (владелец 06.12.2026).
    showToast(t('{nick} с тобой', { nick: who.nickname || t('Друг') }))
    showAwayCard(
      { uid: 'party-join:' + who.userId, nick: who.nickname || t('Игрок'), text: t('зашёл в твою комнату'), ts: Date.now(), kind: 'online', open: 'friends' },
      useGame.getState().list.length > 0,
    )
  }, [party, t])

  useEffect(() => {
    for (const inv of invites) {
      if (seen.current.has(inv.id)) continue
      seen.current.add(inv.id)
      if (useUi.getState().screen === 'play') continue
      showToast(t('{nick} зовёт в компанию', { nick: inv.from.nickname || t('Друг') }), 'ok', undefined, {
        label: t('Войти'),
        run: () =>
          void acceptPartyInvite(inv.id).then((p) => {
            if (p) setScreen('play')
          }),
      })
    }
  }, [invites])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== PTT_KEY_CODE || e.repeat || typing(e.target)) return
      holdToTalk(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === PTT_KEY_CODE) holdToTalk(false)
    }
    const blur = () => holdToTalk(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  const set = usePartyStore.getState().set
  const holdRoom = useRoomHold((st) => st.room)
  return (
    <Suspense fallback={null}>
      {millida ? <RoomInvites /> : null}
      {holdRoom ? <RoomHoldBar /> : null}
      {inviteOpen ? <PartyRoomsMenu key="f" start="friends" close={() => set({ inviteOpen: false, roomsOpen: false })} /> : null}
      {roomsOpen && !inviteOpen ? <RoomsMenu close={() => set({ roomsOpen: false })} /> : null}
      {lfgOpen ? <LfgModal close={() => set({ lfgOpen: false })} /> : null}
      {ageOpen && !lfgOpen ? <AgeModal close={() => set({ ageOpen: false })} /> : null}
      {packAsk ? (
        <PackConfirmModal
          ask={packAsk}
          close={(answer) => {
            set({ packAsk: null })
            packAsk.resolve(answer)
          }}
        />
      ) : null}
      {reportAsk ? <ReportModal ask={reportAsk} close={() => set({ reportAsk: null })} /> : null}
    </Suspense>
  )
}
