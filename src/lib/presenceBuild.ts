import { loadProfileSettings } from '../ipc/commands'
import type { ProfileSettings } from '../ipc/commands'

type CatalogTitle = (slug: string) => Promise<string | null>

/**
 * A second install of a catalogue pack used to be named "<pack> <version at install>"
 * and kept that name through every update, so Discord kept showing a version the
 * player no longer had. Catalogue builds are shown by the catalogue title and the
 * version actually installed; anything else keeps the name the player gave it.
 */
export function presenceBuildLabel(build: string, settings: ProfileSettings | null, title: string | null): string {
  const slug = (settings?.catalogPackSlug || '').trim()
  const version = (settings?.catalogPackVersion || '').trim()
  const name = (title || '').trim()
  if (!slug || !version || !name) return build
  return name + ' ' + version
}

const catalogTitle: CatalogTitle = async (slug) => {
  const { loadCatalogPacks } = await import('../components/playhub/data')
  const packs = await loadCatalogPacks()
  const hit = packs.find((p) => p.slug === slug)
  return hit ? hit.title : null
}

const labels = new Map<string, Promise<string>>()

/** One lookup per game session: the build cannot be updated while the game runs. */
export function presenceBuild(build: string, sessionAt: number, title: CatalogTitle = catalogTitle): Promise<string> {
  const key = sessionAt + '|' + build
  let label = labels.get(key)
  if (!label) {
    labels.clear()
    label = loadProfileSettings(build)
      .catch(() => null)
      .then(async (st) => {
        const slug = (st?.catalogPackSlug || '').trim()
        const name = slug ? await title(slug).catch(() => null) : null
        return presenceBuildLabel(build, st, name)
      })
    labels.set(key, label)
  }
  return label
}
