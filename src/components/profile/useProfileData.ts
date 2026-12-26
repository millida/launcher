import { useCallback, useEffect, useState } from 'react'
import { loadInventory } from '../../lib/rubies'
import { ownNick } from '../../state/accounts'
import { useGameNick } from '../../state/gameNick'
import { usePlayStats } from '../../state/playStats'
import { useFriends } from '../../state/friends'
import { usePlus } from '../../state/plus'
import { normRarity } from '../shop/rarity'
import { hasMillidaAccount } from '../../lib/api'
import { fetchFriendProfile, fetchMyProfile, fetchPins, localProfile, readLocalPick, savePins, writeLocalPick, type FriendView, type MyProfile, type ShowcaseItem } from '../../lib/profile'
import type { ProfileTarget } from '../../state/profileView'

/** Мой ник в профиле — тот же, что на сайте. */
export const myNick = () => ownNick(hasMillidaAccount(), useGameNick.getState().accountNick)

async function localMine(): Promise<MyProfile> {
  const inv = await loadInventory().catch(() => null)
  const items: ShowcaseItem[] | null = inv && (inv.items ?? []).map((i) => ({ code: i.code, name: i.name, rarity: normRarity(i.rarity) ?? 'COMMON', slot: i.slot, previewUrl: i.previewUrl }))
  const plus = usePlus.getState()
  return localProfile({
    nick: myNick() || 'Steve',
    hours: Math.floor(usePlayStats.getState().stats.total_seconds / 3600),
    friends: useFriends.getState().friends.length,
    tier: plus.tier === 'DIAMOND' ? 'DIAMOND' : plus.active ? 'PLUS' : null,
    items,
  })
}

/** Закреплённые: выбор, сделанный без связи, уезжает на сервер при первом успехе и до тех пор главнее. */
async function pinsNow(saved: string[]): Promise<string[]> {
  const pending = readLocalPick()
  if (!hasMillidaAccount()) return pending ?? saved
  if (!pending) return fetchPins().catch(() => saved)
  return savePins(pending).then((on) => (writeLocalPick(null), on), () => pending)
}

/** Свой профиль: служба, а без неё — локальный. */
export function useMyProfile() {
  const [mine, setMine] = useState<MyProfile | null>(null)
  const [error, setError] = useState(false)
  const load = useCallback(async () => {
    setError(false)
    try {
      const m = await fetchMyProfile().catch(localMine)
      setMine({ ...m, pins: await pinsNow(m.pins) })
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])
  return { mine, setMine, error, reload: load }
}

/** Запомнить закреплённые: на сервере, а без него — на этом ПК. */
export async function keepPins(codes: string[]): Promise<'server' | 'local'> {
  try {
    if (!hasMillidaAccount()) throw new Error('без аккаунта')
    await savePins(codes)
    writeLocalPick(null)
    return 'server'
  } catch {
    writeLocalPick(codes)
    return 'local'
  }
}

export function useFriendProfile(target: ProfileTarget | null) {
  const [view, setView] = useState<FriendView | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!target || target.own) return
    let alive = true
    setView(null)
    setError(false)
    fetchFriendProfile(target.uid, target.nick)
      .then((v) => alive && setView(v))
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [target?.uid, target?.nick, target?.own])
  return { view, error }
}
