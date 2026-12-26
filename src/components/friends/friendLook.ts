import { api } from '../../lib/api'
import { nickLookSkin } from '../../lib/lobbySkin'
import { stampSkin } from '../../lib/skinStamp'
import type { Person } from './companyScene'

export type Look = Omit<Person, 'id'>

const looks = new Map<string, Promise<Look>>()
/** Скин и вещи друга. Вещей служба не отдала — он стоит в одном скине. */
export function friendLook(nick: string): Promise<Look> {
  const hit = looks.get(nick)
  if (hit) return hit
  const worn = api<{ equipped?: { id?: string; variant?: string }[] }>('/users/public/' + encodeURIComponent(nick) + '/look').then(
    (r) => (r.equipped ?? []).flatMap((x) => (x.id ? [x.variant && !x.id.includes('~') ? x.id + '~' + x.variant : x.id] : [])),
    () => [] as string[],
  )
  const p = Promise.all([nickLookSkin(nick), worn]).then(async ([s, codes]) => ({ url: await stampSkin(s.skin), slim: s.slim, codes }))
  looks.set(nick, p)
  // Переоделся — увидим при следующем заходе.
  p.then(() => window.setTimeout(() => looks.delete(nick), 60_000), () => looks.delete(nick))
  return p
}
