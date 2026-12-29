import { create } from 'zustand'
import { inviteCodeInClipboard } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { befriendPending } from '../lib/friendLink'
import { loadInvites, onboardingInvite, peekInviteCode, rememberInviteCode, dropInviteCode, type InviteOverview } from '../lib/referrals'

/** Кто позвал новичка: строка на экране «Во что играть?». `wait` — место держим, пока служба отвечает; `off` — спрашивать некого. */
interface FirstFriend {
  state: 'wait' | 'off' | 'ask' | 'known'
  nick: string
}

export const useFirstFriend = create<FirstFriend>(() => ({ state: 'wait', nick: '' }))

const show = (d: InviteOverview): void =>
  useFirstFriend.setState(d.invitedBy ? { state: 'known', nick: d.invitedBy.nickname ?? '' } : { state: d.canApply ? 'ask' : 'off', nick: '' })

/** Код из ссылки или из буфера засчитывается сам; не вышло — остаётся поле. */
export async function settleFirstFriend(): Promise<void> {
  if (!peekInviteCode() && hasTauri()) {
    const code = await inviteCodeInClipboard().catch(() => null)
    if (code) rememberInviteCode(code)
  }
  await befriendPending(true).catch(() => false)
  await loadInvites().then(show, (e) => {
    useFirstFriend.setState({ state: 'off', nick: '' })
    throw e
  })
}

export async function nameFriend(code: string): Promise<void> {
  show(await onboardingInvite(code))
  dropInviteCode()
}
