import { loaderBlock, type LoaderId } from './loaderSupport'

/// Where a build whose loader does not exist for its game version can go: Forge when it exists
/// for that version (mods of Fabric do not carry over, the player is told), otherwise vanilla.
export function loaderFallbacks(version: string, kind = 'release'): LoaderId[] {
  return loaderBlock('forge', version, kind) === null ? ['forge', 'vanilla'] : ['vanilla']
}
