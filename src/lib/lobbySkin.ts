import { nickSkinUrl } from './characterStage'
import { loadWardrobe, textureVersion } from './gameProfile'
import { lookHint } from './lookHint'
import { lookOwner } from '../state/accounts'
import { detectSlimFromUrl, slimDrawnFromUrl } from './skinArms'
import { answerOr, type Wait } from './lobbyLook'
import { MANNEQUIN_URL, noteBareSkin } from '../state/bareSkin'
import { guestLook } from './guestHero'

/** Скин, плащ и тип рук игрока: то, во что одета фигура на главной до косметики. */
export interface LookSkin {
  skin: string
  slim: boolean
  cape: string | null
  skinFailed?: boolean
}

/**
 * The nick skin is the stand-in for a hung wardrobe, so it must not hang itself: an image load has
 * no limit, and while it waited the home figure had no look at all and the stage stayed empty.
 */
export const SLIM_DETECT_WAIT_MS = 2500

/**
 * The arms the figure really wears. The engine narrows the arms of a slim-drawn skin the wardrobe
 * calls classic, so cosmetics and skin masks must follow the same answer or wide sleeves hang off
 * thin arms.
 */
export async function wornSlim(skin: string, slim: boolean, wait?: Wait): Promise<boolean> {
  if (slim) return true
  return answerOr(
    slimDrawnFromUrl(skin).catch(() => false),
    SLIM_DETECT_WAIT_MS,
    () => false,
    wait,
  )
}

export async function nickLookSkin(nick: string, wait?: Wait): Promise<LookSkin> {
  const skin = nickSkinUrl(nick)
  // A skin found by nick carries no arm type, so it is read from the texture
  // exactly as the wardrobe does; otherwise an Alex skin got Steve arms here.
  const slim = await answerOr(
    detectSlimFromUrl(skin).catch(() => false),
    SLIM_DETECT_WAIT_MS,
    () => false,
    wait,
  )
  return { skin, slim, cape: null }
}

export async function loadLookSkin(nick: string, signedIn: boolean): Promise<LookSkin> {
  if (!signedIn) return guestLook(signedIn) ?? nickLookSkin(nick)
  // Скин только что применили здесь же (lib/lookHint) — берём ответ применения, гардероб не спрашиваем.
  const applied = lookHint(lookOwner())?.texture
  let wardrobeFailed = false
  const wardrobe = applied
    ? null
    : await loadWardrobe().catch(() => {
        wardrobeFailed = true
        return null
      })
  const active = applied ?? wardrobe?.active
  // Мимо кэша — только после смены скина или плаща: адрес на аккаунте бывает тем же, а смена одних
  // вещей скин не меняет, и картинка берётся из памяти (lib/textureSource).
  const fresh = (u: string) => (textureVersion && !/^(data|blob):/i.test(u) ? u + (u.includes('?') ? '&' : '?') + 'v=' + textureVersion : u)
  const cape = active?.capeUrl ? fresh(active.capeUrl) : null
  // Гардероб ответил и своего скина нет: серый манекен вместо Стива, чтобы его хотелось сменить.
  if (active && !active.skinUrl) {
    noteBareSkin(true)
    return { skin: MANNEQUIN_URL, slim: false, cape }
  }
  if (active?.skinUrl) noteBareSkin(false)
  if (active?.skinUrl) {
    const skin = fresh(active.skinUrl)
    return { skin, slim: await wornSlim(skin, active.model === 'slim'), cape }
  }
  const byNick = { ...(await nickLookSkin(nick)), cape }
  return wardrobeFailed ? { ...byNick, skinFailed: true } : byNick
}
