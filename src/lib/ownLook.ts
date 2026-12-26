import { MANNEQUIN_URL } from '../state/bareSkin'
import { guestLook } from './guestHero'
import { loadLookSkin, type LookSkin } from './lobbySkin'
import { keptLookSkin } from './lookCache'

/** Своего скина не нашли вовсе: серый манекен, а не чужой человек. */
export const NOBODY: LookSkin = { skin: MANNEQUIN_URL, slim: false, cape: null }

/**
 * Скин самого игрока для любого окна, где стоит герой (владелец 26.12.2026: «награда на чужом скине»).
 * Сначала живой ответ: запомненный бывает старым — скин сменили на сайте, а лобби с тех пор не открывали.
 * Служба молчит — последний свой скин, и только без него скин ника. Гость видит своего героя.
 */
export async function ownLook(nick: string, signedIn: boolean, ms = 6000): Promise<LookSkin> {
  const guest = guestLook(signedIn)
  if (guest) return guest
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((ok) => void (timer = setTimeout(() => ok(null), ms)))
  const live = await Promise.race([loadLookSkin(nick, signedIn).catch(() => null), late])
  clearTimeout(timer)
  if (live && !live.skinFailed) return live
  return (await keptLookSkin(nick)) ?? live ?? NOBODY
}
