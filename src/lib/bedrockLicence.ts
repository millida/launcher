import type { BedrockOwnership } from '../ipc/commands'

export type BedrockAccess = 'owned' | 'not_owned' | 'no_microsoft' | 'unavailable' | 'load'

export function bedrockAccessOf(ownership: BedrockOwnership | string | null, hasMicrosoft: boolean): BedrockAccess {
  if (!hasMicrosoft) return 'no_microsoft'
  if (ownership === null) return 'load'
  if (ownership === 'owned' || ownership === 'not_owned') return ownership
  if (ownership === 'signed_out') return 'no_microsoft'
  return 'unavailable'
}

export function licenceAccount<T extends { id: string; kind: string }>(list: T[], active: string): T | null {
  const current = list.find((a) => a.id === active)
  if (current && current.kind === 'microsoft') return current
  return list.find((a) => a.kind === 'microsoft') || null
}
