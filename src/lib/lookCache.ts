import { idbGet, idbSet } from './idbCache'
import type { LookSkin } from './lobbySkin'
import { textureSource } from './textureSource'
import { isGreyLook } from '../state/bareSkin'

const KEY = 'lobby-look:v1:'
const MAX_AGE_MS = 30 * 86_400_000

const isData = (u: string | null | undefined): u is string => !!u && /^data:image\//i.test(u)

export async function keptLookSkin(nick: string): Promise<LookSkin | null> {
  try {
    const row = await idbGet<LookSkin>(KEY + nick)
    if (!row || Date.now() - row.at > MAX_AGE_MS) return null
    const v = row.value
    return v && isData(v.skin) && !isGreyLook(v.skin) ? { skin: v.skin, slim: !!v.slim, cape: isData(v.cape) ? v.cape : null } : null
  } catch {
    return null
  }
}

/** Картинка из самой сборки (герой) и показ в браузере идут мимо ядра: читаем сами, иначе запомненным остаётся прежний скин. */
const dataOf = async (url: string): Promise<string> => {
  const src = await textureSource(url)
  if (isData(src) || /^https?:/i.test(src)) return src
  const r = await fetch(src)
  if (!r.ok) return src
  return 'data:image/png;base64,' + btoa(Array.from(new Uint8Array(await r.arrayBuffer()), (b) => String.fromCharCode(b)).join(''))
}

export async function keepLookSkin(nick: string, look: LookSkin): Promise<void> {
  const [skin, cape] = await Promise.all([look.skin, look.cape].map((u) => (u ? dataOf(u).catch(() => null) : null)))
  if (!isData(skin)) return
  await idbSet<LookSkin>(KEY + nick, { skin, slim: look.slim, cape: isData(cape) ? cape : null })
}

const OUTFIT_KEY = 'lobby-outfit:v1:'

/**
 * Вещи последнего образа по нику: первый кадр лобби до ответа сети встаёт уже одетым, а не голым
 * скином (04.11.2026: «при перезапуске первым кадром голый персонаж»). Вещи — как их собрала
 * сцена (карточка каталога и текстура варианта); любой сбой — просто «вещей нет».
 */
export async function keptLookOutfit<T>(nick: string): Promise<T[]> {
  try {
    const row = await idbGet<T[]>(OUTFIT_KEY + nick)
    if (!row || Date.now() - row.at > MAX_AGE_MS) return []
    return Array.isArray(row.value) ? row.value : []
  } catch {
    return []
  }
}

export function keepLookOutfit<T>(nick: string, items: T[]): Promise<void> {
  return idbSet<T[]>(OUTFIT_KEY + nick, items).catch(() => {})
}
