import type { Account } from './accounts'

/** Игровой профиль Millida: имя, под которым человек в игре, и его постоянный UUID. */
export interface PlayProfile {
  name: string
  uuid: string
}

const isMillida = (a: Account) => a.kind === 'millida' || a.kind === 'tg'
const flat = (uuid?: string) => (uuid || '').replace(/-/g, '').toLowerCase()

/**
 * Играют офлайн-ником или лицензией, аккаунт Millida игроком не бывает (владелец 26.12.2026). Кто играл под ним, получает
 * офлайн-ник с тем же именем, буква в букву: с ним игра берёт ту же сессию Millida и тот же UUID (accounts, launchAuthKind).
 * UUID лежит и в самой строке: человек вышел из Millida — в одиночных мирах он остаётся собой. Сменил имя на Millida — ник
 * меняется следом. null — делать нечего.
 */
export function playAsNick(list: readonly Account[], active: string, p: PlayProfile, newId: () => string): { list: Account[]; active: string } | null {
  if (!p.name || !flat(p.uuid)) return null
  const now = list.find((a) => a.id === active) ?? list[0]
  const mine = list.find((a) => a.kind === 'offline' && flat(a.uuid) === flat(p.uuid))
  const twin = list.find((a) => a.kind === 'offline' && a.nick === p.name)
  const renamed = mine && mine.nick !== p.name
  if (!renamed && now && !isMillida(now)) return null
  const next = list.filter((a) => !(renamed && twin && a.id === mine.id)).map((a) => ({ ...a }))
  let player = next.find((a) => a.id === (twin ?? mine)?.id)
  if (player) Object.assign(player, { nick: p.name, uuid: p.uuid })
  else next.push((player = { id: newId(), nick: p.name, kind: 'offline', uuid: p.uuid }))
  const moves = !now || isMillida(now) || now.id === mine?.id
  return { list: next, active: moves ? player.id : active }
}

/** Кого показывать в «Кто играет?». */
export const players = (list: readonly Account[]): Account[] => list.filter((a) => !isMillida(a))

/** Офлайн-ник, который принадлежит вошедшему в Millida: у него свой скин и своё лицо, а не Стив. */
export const ownsNick = (a: Account | null | undefined, signedIn: boolean, profileNick: string): boolean => !!a && a.kind === 'offline' && signedIn && !!profileNick && a.nick === profileNick
