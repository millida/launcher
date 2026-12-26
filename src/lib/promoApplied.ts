// Which build already got which server the service adds to every build (lib/promoServers).
const KEY = 'm-promo-servers'

export const appliedKey = (profile: string, addr: string): string => profile + '\n' + addr

export function readApplied(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

export function writeApplied(applied: Set<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...applied]))
  } catch (e) {
    console.warn('[promo-servers] save', e)
  }
}

/** A server switched-off auto-add took back is added again once the player turns the switch on. */
export function forgetApplied(gone: readonly { profile: string; ip: string }[]): void {
  if (!gone.length) return
  const applied = readApplied()
  for (const g of gone) applied.delete(appliedKey(g.profile, g.ip))
  writeApplied(applied)
}
