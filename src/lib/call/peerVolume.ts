/**
 * Громкость каждого человека в голосе пати (как в Discord: тихого друга громче, крикуна тише).
 * Хранится по аккаунту, переживает перезапуск; 100 % — как прислал, 0 % — не слышно, до 200 %.
 */
export const PEER_VOLUME_KEY = 'm-party-peer-volume'
export const PEER_VOLUME_MAX = 200
/** Сколько людей помним: слайдер трогают у друзей, а не у всех встречных. */
const KEEP = 60
/** Предел службы голоса: столько человек в одной пати. */
const RELAY_PEERS = 16

export type PeerVolumes = Record<string, number>

const clamp = (pct: number) => Math.max(0, Math.min(PEER_VOLUME_MAX, Math.round(pct)))

export function readPeerVolumes(raw: string | null): PeerVolumes {
  try {
    const v = JSON.parse(raw || '{}') as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: PeerVolumes = {}
    for (const [id, pct] of Object.entries(v as Record<string, unknown>)) {
      if (typeof pct === 'number' && Number.isFinite(pct) && id) out[id] = clamp(pct)
    }
    return out
  } catch {
    return {}
  }
}

/** Новое значение — последним: при переполнении забываются самые давние. 100 % не храним. */
export function withPeerVolume(map: PeerVolumes, userId: string, pct: number): PeerVolumes {
  const next: PeerVolumes = { ...map }
  delete next[userId]
  const v = clamp(pct)
  if (v !== 100) next[userId] = v
  const ids = Object.keys(next)
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP))) delete next[id]
  return next
}

export const peerVolumeOf = (map: PeerVolumes, userId: string): number => map[userId] ?? 100

/** Что уходит ядру: только люди этой пати, не больше, чем вмещает голос. */
export function relayPeers(map: PeerVolumes, members: string[]): PeerVolumes {
  const out: PeerVolumes = {}
  for (const id of members.slice(0, RELAY_PEERS)) if (id in map) out[id] = map[id]!
  return out
}
