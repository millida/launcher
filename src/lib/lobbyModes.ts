import type { Profile } from '../ipc/commands'
import type { LobbyMode } from '../state/lobbyMode'

export const modeKey = (m: LobbyMode) => m.kind + ':' + (m.kind === 'build' ? m.name : m.kind === 'version' ? m.version : m.kind === 'premium' ? m.id : m.slug)
export const modeName = (m: LobbyMode) => (m.kind === 'version' ? 'Minecraft ' + m.version : m.kind === 'premium' ? m.title : m.name)

/** Свои сборки, последняя запущенная — первой. */
export function recentBuilds(profiles: readonly Profile[], played: readonly { key: string; last: number }[]): LobbyMode[] {
  const last = new Map(played.map((b) => [b.key, b.last]))
  return [...profiles].sort((a, b) => (last.get(b.name) || 0) - (last.get(a.name) || 0)).map((p) => ({ kind: 'build', name: p.name }))
}
