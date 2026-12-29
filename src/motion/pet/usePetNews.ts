import { useEffect, type RefObject } from 'react'
import { useDaily } from '../../state/daily'
import { useFriends } from '../../state/friends'
import type { Pet } from './pet'

/** Друзья заходят пачкой: машет одному, остальных в эту минуту не встречает. */
const GREET_MS = 60_000
/** Столько после входа список друзей ещё собирается: это не «вошёл друг». */
const SETTLE_MS = 8000

/** Новости лобби, которые героя радуют: забрал бонус, вошёл друг. */
export function usePetNews(pet: RefObject<Pet | null>, on: boolean): void {
  useEffect(() => {
    if (!on) return
    const since = Date.now()
    let greeted = 0
    const online = () => new Set(useFriends.getState().friends.filter((f) => f.online).map((f) => f.userId))
    let was = online()
    const offFriends = useFriends.subscribe((s, p) => {
      if (s.friends === p.friends) return
      const now = online()
      const came = [...now].some((id) => !was.has(id))
      was = now
      const t = Date.now()
      if (!came || t - since < SETTLE_MS || t - greeted < GREET_MS) return
      greeted = t
      pet.current?.feel('wave')
    })
    // Окно награды закрыли: вещь уже его.
    const offDaily = useDaily.subscribe((s, p) => {
      if (p.reveal && !s.reveal) pet.current?.feel('joy', 'admire')
    })
    return () => {
      offFriends()
      offDaily()
    }
  }, [pet, on])
}
