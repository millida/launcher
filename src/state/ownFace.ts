import { create } from 'zustand'
import { lookOwner } from './accounts'

/**
 * Лицо надетого скина. Служба голов отдаёт лицо по нику и помнит его: после «Надеть» в углу до перезапуска стоял
 * прежний скин, а у новичка — Стив (29.12.2026). Своё лицо берём из той же картинки, что надета на героя в лобби.
 */
const KEY = 'm-own-face'
/** Лицо с прошлого раза: на старте скин ещё едет, и вместо своего лица секунду стоял бы Стив. Чужому аккаунту не показываем. */
function remembered(): string {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) || 'null') as { who?: string; face?: string } | null
    return was?.who === lookOwner() && was.face ? was.face : ''
  } catch {
    return ''
  }
}

function keep(face: string) {
  useOwnFace.setState({ face })
  try {
    if (face) localStorage.setItem(KEY, JSON.stringify({ who: lookOwner(), face }))
    else localStorage.removeItem(KEY)
  } catch (e) {
    console.warn('[own-face] not remembered', e)
  }
}

export const useOwnFace = create<{ face: string }>(() => ({ face: remembered() }))

/** Вырезка тянет за собой разбор скинов, а голова стоит на первом кадре: грузим, когда скин уже известен. */
const cut = (skin: string) => import('../lib/skinFace').then((m) => m.skinFace(skin))

/** null — в этом запуске скин ещё не называли: «нет скина» тогда тоже ответ, а не повтор. */
let last: string | null = null
export async function noteOwnFace(skin: string | null, draw = cut): Promise<void> {
  if (last === (skin ?? '')) return
  last = skin ?? ''
  if (!skin) return keep('')
  const face = await draw(skin).catch((e) => {
    console.warn('[own-face]', e)
    return ''
  })
  if (last === skin) keep(face)
}
