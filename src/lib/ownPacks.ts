// The list of Millida modpacks (GET /catalog/packs, public), cached per interface language.
import { api } from './api'
import { cachedCatalog } from './catalogCache'
import { langKey } from './langKey'
import { hasTauri } from '../ipc/tauri'
import { millidaPacks } from '../ipc/commands'
import type { MillidaPack } from '../ipc/commands'

export const ownPacksKey = (): string => langKey('site:own-packs')

export function loadOwnPacksRaw(): Promise<MillidaPack[]> {
  return cachedCatalog(
    ownPacksKey(),
    () => (hasTauri() ? millidaPacks() : api<MillidaPack[]>('/catalog/packs')).then((l) => (Array.isArray(l) ? l : []).filter((p) => p && p.slug)),
    { persist: true },
  )
}
