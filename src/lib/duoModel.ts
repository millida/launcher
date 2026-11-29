// The clips of paired emotes, copied from the public mod's emotes/duo.json: the mod plays its own copy too, so the
// preview must not depend on the server's model file holding them. No network, no disk.
import type { CosmeticModelFile } from './gameProfile'
import own from './duoClips.json'

const clipsOf = (animations: unknown): Record<string, unknown> => {
  const root = (animations ?? {}) as Record<string, unknown>
  return ((root['animations'] as Record<string, unknown> | undefined) ?? root) as Record<string, unknown>
}

/** A clip the server sends wins; the copy fills the missing ones. */
export function withDuoClips(file: CosmeticModelFile | null): CosmeticModelFile {
  return { geometry: file?.geometry ?? null, geometrySlim: file?.geometrySlim, animations: { animations: { ...own.animations, ...clipsOf(file?.animations) } } }
}
