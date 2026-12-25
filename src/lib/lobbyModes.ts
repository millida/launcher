import type { Profile } from '../ipc/commands'
import { sameMode, type LobbyMode } from '../state/lobbyMode'

export const modeKey = (m: LobbyMode) => m.kind + ':' + (m.kind === 'build' ? m.name : m.kind === 'version' ? m.version : m.kind === 'premium' ? m.id : m.slug)
export const modeName = (m: LobbyMode) => (m.kind === 'version' ? 'Minecraft ' + m.version : m.kind === 'premium' ? m.title : m.name)

/** Свои сборки, последняя запущенная — первой. */
export function recentBuilds(profiles: readonly Profile[], played: readonly { key: string; last: number }[]): LobbyMode[] {
  const last = new Map(played.map((b) => [b.key, b.last]))
  return [...profiles].sort((a, b) => (last.get(b.name) || 0) - (last.get(a.name) || 0)).map((p) => ({ kind: 'build', name: p.name }))
}

/** Всё, на что можно сменить плашку лобби: выбранное из каталога, свои сборки, затем `more` — то, чего среди своих нет. */
export function pickList(chosen: LobbyMode | null, builds: readonly LobbyMode[], more: readonly LobbyMode[]): LobbyMode[] {
  const out: LobbyMode[] = []
  const mine = (m: LobbyMode) => builds.some((b) => modeName(b) === modeName(m))
  for (const m of [...(chosen && chosen.kind !== 'build' ? [chosen] : []), ...builds, ...more.filter((x) => !mine(x))]) if (!out.some((x) => sameMode(x, m))) out.push(m)
  return out
}
