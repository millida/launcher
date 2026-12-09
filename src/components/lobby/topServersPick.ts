import { honestOnline } from '../../lib/onlineHonest'
import type { SnapshotServer } from '../../lib/snapshot'

const MAX_ROWS = 4
export const MIN_ROWS = 3

/** Живые серверы из первой десятки рейтинга, по честному онлайну (накрученный не считается). */
export function pickTopServers(list: SnapshotServer[]): SnapshotServer[] {
  return list
    .filter((s) => s.isOnline && !!s.ip && honestOnline(s) > 0)
    .sort((a, b) => honestOnline(b) - honestOnline(a))
    .slice(0, MAX_ROWS)
}
