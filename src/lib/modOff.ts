// «Вещи не видно в игре: мод выключен» — when the line is worth showing. No interface here.

const WEEK_MS = 7 * 24 * 3600_000

export interface ModOffFacts {
  /** Items the figure wears; an emote alone does not count, it is never seen on a standing player. */
  worn: number
  /** The switch of the whole launcher. */
  enabled: boolean
  /** The player's switch of this build. */
  on: boolean
  /** The mod exists for the game and the loader of the build: otherwise switching it on changes nothing. */
  fits: boolean
  /** The version of the mod in the catalogue, '' when it did not answer. */
  version: string
}

export interface Hidden {
  at: number
  version: string
}

export function parseHidden(raw: string): Hidden | null {
  try {
    const v = JSON.parse(raw) as Partial<Hidden> | null
    return v && Number.isFinite(v.at) ? { at: Number(v.at), version: typeof v.version === 'string' ? v.version : '' } : null
  } catch {
    return null
  }
}

/**
 * Closed — quiet for a week. A new version of the mod asks once more before that: people switch the mod off after a
 * crash (1 685 of 3 796 computers, 23.12.2026) and never learn that the cause was fixed.
 */
export function modOffWanted(f: ModOffFacts, hidden: Hidden | null, now: number): boolean {
  if (!f.worn || !f.fits || (f.enabled && f.on)) return false
  if (!hidden) return true
  const newer = !!f.version && !!hidden.version && f.version !== hidden.version
  return newer || now - hidden.at >= WEEK_MS || hidden.at > now
}
