import { useEffect, useState } from 'react'
import { useMarketOffers } from '../i18n'
import { usePromo } from '../state/promo'
import { useProfiles } from '../state/profiles'
import { useLobby, type LobbyMode } from '../state/lobbyMode'
import { ANARCHY, anarchyMode, targetsAnarchy } from './ownServer'
import { loadAnarchyOnline } from './anarchy'

/** Свежая ванилла: ставится сама, если сервера для первого дня нет. */
export const FIRST_VERSION = '1.21.11'

/** Что запустит «Играть» у новичка: выбранное им, наш сервер или свежая ванилла (так же решает лобби, screens/Play). */
export function useFirstTarget(): { mode: LobbyMode; title: string; online: number | null } {
  const picked = useLobby((s) => s.picked)
  const servers = useLobby((s) => s.servers)
  const profiles = useProfiles((s) => s.profiles)
  const promo = usePromo((s) => s.promo.lobby === ANARCHY.mode)
  const offers = useMarketOffers('partners')
  const chosen = picked && (picked.kind !== 'build' || profiles.some((p) => p.name === picked.name)) ? picked : null
  const mode: LobbyMode = chosen ?? (offers && promo ? anarchyMode() : { kind: 'version', version: FIRST_VERSION })
  const ours = targetsAnarchy(mode)
  const [anarchy, setAnarchy] = useState<number | null>(null)
  useEffect(() => {
    if (!ours) return
    let alive = true
    void loadAnarchyOnline().then((n) => alive && setAnarchy(n))
    return () => {
      alive = false
    }
  }, [ours])
  const title = mode.kind === 'version' ? 'Minecraft ' + mode.version : mode.kind === 'premium' ? mode.title : mode.name
  const online = mode.kind !== 'server' ? null : ours ? anarchy : (servers.find((s) => s.slug === mode.slug)?.online ?? null)
  return { mode, title, online }
}
