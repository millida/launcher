import { BARE_FACE } from '../lib/heads'
import { useAccounts, getAccount, getMillidaAccount } from './accounts'
import { useBareSkin } from './bareSkin'
import { useGameNick } from './gameNick'
import { useOwnFace } from './ownFace'

/** Моё лицо под этим ником: белое, пока своего скина нет, иначе из надетого скина. null — ник чужой или лицо ещё не готово. */
export function useOwnHead(nick?: string): string | null {
  const bare = useBareSkin((s) => s.bare === true)
  const face = useOwnFace((s) => s.face)
  useAccounts((s) => s.active)
  const game = useGameNick((s) => s.name)
  if (!nick || ![getAccount()?.nick, getMillidaAccount()?.nick, game].includes(nick)) return null
  return bare ? BARE_FACE : face || null
}
