import { inviteCodeInClipboard } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { befriendPending } from '../lib/friendLink'
import { peekInviteCode, rememberInviteCode } from '../lib/referrals'

/** Новичка позвал друг: код из ссылки или из буфера засчитывается сам, без вопросов. Ввести руками — в «Друзьях». */
export async function settleFirstFriend(): Promise<void> {
  if (!peekInviteCode() && hasTauri()) {
    const code = await inviteCodeInClipboard().catch(() => null)
    if (code) rememberInviteCode(code)
  }
  await befriendPending(true)
}
